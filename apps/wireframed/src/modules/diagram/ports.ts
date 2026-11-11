import { resolvePortColour } from '@/modules/settings/store';
import rules from './wire-rules.json';

export { rules as wireRules };

/** The connectors to offer for an end. One the part came with, such as MC4, stays on the list while it's fitted. */
export const connectorChoices = (current: string): string[] => (rules.terminations.connectorTypes.includes(current) ? rules.terminations.connectorTypes : [current, ...rules.terminations.connectorTypes]);

// Connection rules. They're safety rules, so wire-rules.test.ts holds them to a recorded verdict on
// every pair of port types.

const TYPES = new Set(rules.types);
const POLARITY: Record<string, string> = rules.polarity;
const OPPOSITE: Record<string, string> = rules.opposite;
const FAMILY: Record<string, string> = rules.family;
const COMPATIBLE = new Set(rules.compatible.flatMap(([a, b]) => [`${a as string}|${b as string}`, `${b as string}|${a as string}`]));

export interface WirablePort {
	type: string;
	custom?: unknown;
}

export interface WirableNode {
	id: string;
	label?: string | undefined;
	data: { [key: string]: unknown };
}

const isCustom = (port: WirablePort): boolean => port.custom !== undefined && port.custom !== null;
const known = (type: string): string => (TYPES.has(type) ? type : 'OPEN');

/** Whether two conductors may share a connection, leaving polarity and components aside. */
export function canConnectPortTypes(a: string, b: string): boolean {
	const left = known(a);
	const right = known(b);
	return left === 'OPEN' || right === 'OPEN' || left === right || COMPATIBLE.has(`${left}|${right}`);
}

/** Opposite poles of the same system. Joining them is either a series link or a short. */
export function areOppositePoles(a: WirablePort, b: WirablePort): boolean {
	if (isCustom(a) || isCustom(b)) return false;
	const left = POLARITY[known(a.type)];
	const right = POLARITY[known(b.type)];
	return !!left && !!right && OPPOSITE[left] === right;
}

const nameOf = (node: WirableNode | undefined, fallback: string): string =>
	node?.label || (node?.data['label'] as string | undefined) || fallback;

export function canConnectPorts(a: WirablePort, b: WirablePort, nodeA?: WirableNode, nodeB?: WirableNode): boolean {
	if (nodeA && nodeB && nodeA.id === nodeB.id && areOppositePoles(a, b)) return false;
	if (isCustom(a) || isCustom(b)) return true;
	if (areOppositePoles(a, b)) return nodeA?.data['seriesAllowed'] === true && nodeB?.data['seriesAllowed'] === true;
	return canConnectPortTypes(a.type, b.type);
}

/** Why two ports can't be wired, in the words to show. Null means they can. */
export function connectionRefusal(a: WirablePort, b: WirablePort, nodeA?: WirableNode, nodeB?: WirableNode): string | null {
	if (canConnectPorts(a, b, nodeA, nodeB)) return null;
	const isSeries = areOppositePoles(a, b);
	if (nodeA && nodeB && nodeA.id === nodeB.id && isSeries) {
		return `That would short ${nameOf(nodeA, 'this component')} across its own terminals`;
	}
	if (isSeries) {
		if (!nodeA?.data['seriesAllowed'] && !nodeB?.data['seriesAllowed']) {
			return 'Series wiring not allowed: neither component supports series connections';
		}
		return nodeA?.data['seriesAllowed']
			? `Series wiring not allowed: ${nameOf(nodeB, 'target component')} does not support series connections`
			: `Series wiring not allowed: ${nameOf(nodeA, 'source component')} does not support series connections`;
	}
	const left = known(a.type);
	const right = known(b.type);
	const isPv = (type: string): boolean => type === 'PV+' || type === 'PV-';
	if (isPv(left) !== isPv(right)) {
		return 'A solar array terminal may only be wired to another array terminal: the charge controller is what joins the array to the rest';
	}
	if ((left === 'DC-' && right === 'PE') || (left === 'PE' && right === 'DC-')) {
		return 'A negative may only be landed on a ground stud, not a PE terminal';
	}
	const leftFamily = FAMILY[left];
	const rightFamily = FAMILY[right];
	if (leftFamily !== rightFamily) return `Cannot connect ${leftFamily ?? left} port to ${rightFamily ?? right} port`;
	if (leftFamily === 'AC') return `AC ports must match exactly: ${left} cannot connect to ${right}`;
	if (leftFamily === 'SIGNAL') return `Signal ports must match exactly: ${left} cannot connect to ${right}`;
	return `${left} cannot connect to ${right}`;
}

/** Offers to turn on series wiring from the refusal, for parts that can carry it. */
const SERIES_CAPABLE = new Set(['battery', 'solarPanel', 'appliance', 'light', 'custom']);

export function canOfferSeries(a: WirablePort, b: WirablePort, nodeA: WirableNode & { type: string }, nodeB: WirableNode & { type: string }): boolean {
	return areOppositePoles(a, b) && nodeA.id !== nodeB.id && SERIES_CAPABLE.has(nodeA.type) && SERIES_CAPABLE.has(nodeB.type);
}

export const allowsSeriesSetting = (type: string): boolean => SERIES_CAPABLE.has(type);

export function portColor(type: string): string {
	return resolvePortColour(type);
}
