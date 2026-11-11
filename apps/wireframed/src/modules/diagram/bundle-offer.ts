import type { CatalogPort } from '@/modules/catalog';
import { isBundleWorthOffering, portAnchor, traceCircuits, type CircuitRun } from '@/modules/engine';
import { findPort, wirePath } from './routing';
import type { DiagramDoc, DiagramWire, Point } from './types';

export interface BundleOffer {
	ids: string[];
	names: string;
}

const AC_POLES = ['L', 'L2', 'L3', 'N', 'PE'];
const PARTNERS: Record<string, string[]> = {
	'DC+': ['DC-'],
	'DC-': ['DC+'],
	'PV+': ['PV-'],
	'PV-': ['PV+'],
	...Object.fromEntries(AC_POLES.map((pole) => [pole, AC_POLES.filter((other) => other !== pole)]))
};
const isDcPole = (type: string): boolean => type === 'DC+' || type === 'DC-' || type === 'PV+' || type === 'PV-';
const SAME_LINE = 0.5;
const SAME_CORRIDOR = 50;

const isFree = (wire: DiagramWire | undefined): wire is DiagramWire => !!wire && !wire.bundleId && wire.connectionType !== 'direct';
const portsOf = (doc: DiagramDoc, wire: DiagramWire): (ReturnType<typeof findPort>)[] => [findPort(doc, wire.sourceNodeId, wire.sourcePortId), findPort(doc, wire.targetNodeId, wire.targetPortId)];

function typeOf(port: CatalogPort): string | undefined {
	if ((port as { custom?: unknown }).custom != null) return undefined;
	return port.type === 'L1' ? 'L' : (port.type ?? 'OPEN');
}

/** A wire's pole: what both its ends agree it carries. */
function poleOf(doc: DiagramDoc, wire: DiagramWire): string | undefined {
	const types = portsOf(doc, wire)
		.map((end) => (end ? typeOf(end.port) : undefined))
		.filter((type) => type && type !== 'OPEN');
	return types.length === 0 || types.some((type) => type !== types[0]) ? undefined : types[0];
}

function closeness(doc: DiagramDoc, a: DiagramWire, b: DiagramWire): { shared: number; gap: number } {
	const ends = (wire: DiagramWire) =>
		portsOf(doc, wire).map((end, index) => ({
			node: index === 0 ? wire.sourceNodeId : wire.targetNodeId,
			at: end ? portAnchor(end.node, end.port).point : null
		}));
	const others = ends(b);
	let shared = 0;
	let gap = 0;
	for (const end of ends(a)) {
		const match = others.find((other) => other.node === end.node);
		if (!match) continue;
		shared += 1;
		if (end.at && match.at) gap += Math.hypot(end.at.x - match.at.x, end.at.y - match.at.y);
	}
	return { shared, gap };
}

function pairScore(doc: DiagramDoc, a: DiagramWire, b: DiagramWire): number {
	let score = closeness(doc, a, b).gap;
	const ends = (wire: DiagramWire) => [
		{ node: wire.sourceNodeId, port: findPort(doc, wire.sourceNodeId, wire.sourcePortId)?.port },
		{ node: wire.targetNodeId, port: findPort(doc, wire.targetNodeId, wire.targetPortId)?.port }
	];
	const others = ends(b);
	for (const end of ends(a)) {
		const match = others.find((other) => other.node === end.node)?.port;
		if (!end.port || !match) continue;
		const [ordinal, otherOrdinal] = [end.port.ordinal, match.ordinal];
		if (ordinal != null && otherOrdinal != null) score += ordinal === otherOrdinal ? -1000 : 1000;
		if (end.port.role && end.port.role === match.role) score -= 500;
	}
	return score;
}

function sharedRun(path: Point[] | null, other: Point[] | null): number {
	if (!path || !other) return 0;
	let total = 0;
	for (let i = 0; i + 1 < path.length; i++) {
		const [from, to] = [path[i] as Point, path[i + 1] as Point];
		const horizontal = Math.abs(from.y - to.y) < SAME_LINE;
		for (let j = 0; j + 1 < other.length; j++) {
			const [start, end] = [other[j] as Point, other[j + 1] as Point];
			if (horizontal !== Math.abs(start.y - end.y) < SAME_LINE) continue;
			if (Math.abs((horizontal ? from.y : from.x) - (horizontal ? start.y : start.x)) > SAME_CORRIDOR) continue;
			const low = Math.max(Math.min(horizontal ? from.x : from.y, horizontal ? to.x : to.y), Math.min(horizontal ? start.x : start.y, horizontal ? end.x : end.y));
			const high = Math.min(Math.max(horizontal ? from.x : from.y, horizontal ? to.x : to.y), Math.max(horizontal ? start.x : start.y, horizontal ? end.x : end.y));
			total += Math.max(0, high - low);
		}
	}
	return total;
}

/** The wires that belong beside this one in a loom: its other poles, between the same parts or on a matching circuit. */
function partnersOf(doc: DiagramDoc, wireId: string): DiagramWire[] {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!isFree(wire) || wire.sourceNodeId === wire.targetNodeId) return [];
	const pole = poleOf(doc, wire);
	const wanted = pole ? PARTNERS[pole] : undefined;
	if (!pole || !wanted) return [];
	const betweenSameParts = (other: DiagramWire): boolean =>
		(other.sourceNodeId === wire.sourceNodeId && other.targetNodeId === wire.targetNodeId) || (other.sourceNodeId === wire.targetNodeId && other.targetNodeId === wire.sourceNodeId);
	const alongside = doc.wires.filter((other) => isFree(other) && betweenSameParts(other));
	const ofPole = (type: string) => alongside.filter((other) => poleOf(doc, other) === type);
	const pairings = new Map<string, Map<string, DiagramWire>>();
	const pairedWith = (from: DiagramWire, fromPole: string, toPole: string): DiagramWire | undefined => {
		const key = `${fromPole}|${toPole}`;
		if (!pairings.has(key)) {
			const pairs = new Map<string, DiagramWire>();
			const scored = ofPole(fromPole).flatMap((a) => ofPole(toPole).map((b) => ({ a, b, score: pairScore(doc, a, b) })));
			scored.sort((x, y) => x.score - y.score || x.a.id.localeCompare(y.a.id) || x.b.id.localeCompare(y.b.id));
			const used = new Set<string>();
			for (const { a, b } of scored) {
				if (used.has(a.id) || used.has(b.id)) continue;
				used.add(a.id);
				used.add(b.id);
				pairs.set(a.id, b);
				pairs.set(b.id, a);
			}
			pairings.set(key, pairs);
			pairings.set(`${toPole}|${fromPole}`, pairs);
		}
		return pairings.get(key)?.get(from.id);
	};
	const acPartner = (type: string): DiagramWire | undefined => {
		for (const through of ['N', 'L']) {
			if (pole === through) return pairedWith(wire, pole, type);
			if (type === through) return pairedWith(wire, pole, through);
			const step = pairedWith(wire, pole, through);
			if (step) return pairedWith(step, through, type);
			if (ofPole(through).length > 0) return undefined;
		}
		return pairedWith(wire, pole, type);
	};
	let runs: CircuitRun[] | null = null;
	const returnOnMatchingCircuit = (from: DiagramWire, type: string): DiagramWire | null => {
		runs ??= traceCircuits(doc);
		const run = runs.find((candidate) => candidate.wireIds.includes(from.id));
		if (!run) return null;
		const sameEnds = (other: CircuitRun): boolean =>
			(run.sourceNodeId === other.sourceNodeId && run.loadNodeId === other.loadNodeId) || (run.sourceNodeId === other.loadNodeId && run.loadNodeId === other.sourceNodeId);
		const onMatching = new Set(runs.filter((other) => other.id !== run.id && sameEnds(other)).flatMap((other) => other.wireIds));
		const fromPath = wirePath(doc, from);
		let best: { wire: DiagramWire; run: number } | null = null;
		for (const other of doc.wires) {
			if (other.id === from.id || !onMatching.has(other.id) || !isFree(other) || poleOf(doc, other) !== type || closeness(doc, from, other).shared !== 1) continue;
			const together = sharedRun(fromPath, wirePath(doc, other));
			if (together > 0 && (!best || together > best.run)) best = { wire: other, run: together };
		}
		return best?.wire ?? null;
	};
	const partners: DiagramWire[] = [];
	for (const type of wanted) {
		const partner = isDcPole(pole) ? pairedWith(wire, pole, type) : acPartner(type);
		if (partner) {
			partners.push(partner);
			continue;
		}
		if (!isDcPole(pole)) continue;
		const other = returnOnMatchingCircuit(wire, type);
		if (other && returnOnMatchingCircuit(other, pole)?.id === wire.id) partners.push(other);
	}
	return partners;
}

function memberName(doc: DiagramDoc, wire: DiagramWire): string {
	if (wire.label) return wire.label;
	const port = findPort(doc, wire.sourceNodeId, wire.sourcePortId)?.port;
	if (port?.label) return port.label;
	if (port?.marking) return port.marking;
	const type = port && (port as { custom?: unknown }).custom == null ? port.type : undefined;
	if (type) return type;
	const target = doc.nodes.find((node) => node.id === wire.targetNodeId)?.label;
	return target ? `the cable to ${target}` : 'another cable';
}

/** Offers to tie a wire and its other poles together as one loom, when they run close enough to be worth it. */
export function bundleOffer(doc: DiagramDoc, wireId: string): BundleOffer | null {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return null;
	let members: DiagramWire[];
	try {
		const partners = partnersOf(doc, wireId);
		if (partners.length === 0) return null;
		members = [wire, ...partners];
		if (!isBundleWorthOffering(doc, members.map((member) => member.id))) return null;
	} catch {
		return null;
	}
	const order = (member: DiagramWire): number => {
		const end = findPort(doc, member.sourceNodeId, member.sourcePortId);
		return end ? end.node.ports.filter((port) => port.side === end.port.side).indexOf(end.port) : 0;
	};
	const names = [...members].sort((a, b) => order(a) - order(b)).map((member) => memberName(doc, member));
	const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
	const short = names.every((name) => name.length <= 4) && listed.length <= 12;
	return { ids: members.map((member) => member.id), names: short ? listed : `${members.length} cables` };
}
