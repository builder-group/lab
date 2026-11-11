import { describeNode, slotFuseFamily } from '@/modules/engine';
import data from './fuse-styles.json';
import type { DiagramDoc, DiagramNode, DiagramWire } from './types';

export interface FuseStyle {
	id: string;
	tag: string;
	family: string;
	name: string;
}

export interface FuseSlot {
	label?: string;
	amp?: string;
	style?: string;
	position?: number;
	connectedNodeId?: string;
	groupedNodeIds?: string[];
	groupType?: string;
	calculationInfo?: Record<string, unknown>;
}

/** A type a slot can take. `moveTo` means taking it moves the fuse to that way. `unavailable` says why it can't be chosen. */
export interface FuseStyleOption {
	style: FuseStyle;
	moveTo?: number;
	unavailable?: string;
}

const TYPES = data.types as Record<string, FuseStyle>;
const FAMILY_TYPES = data.familyTypes as Record<string, string[]>;
const COMPONENT_FAMILY_TYPES = data.componentFamilyTypes as Record<string, Record<string, string[]>>;
const ELECTRONIC_TRIP = new Set(data.electronicTrip);
const ELECTRONIC_POSITIONS = data.electronicPositions as Record<string, number[]>;
const FAMILY_RATINGS = data.familyRatings as unknown as Record<string, number[]>;
const INDEPENDENT = data.independentPositions as Record<string, number[]>;
const MODEL_INDEPENDENT = data.modelIndependentPositions as Record<string, Record<string, number[]>>;
const NO_WAY_LAYOUT = new Set(data.noWayLayout);
const FILL_ORDER = data.fillOrder as Record<string, number[]>;
const WAY_COUNTS = data.wayCounts as Record<string, number>;

export const slotsOf = (node: DiagramNode): FuseSlot[] => (node.data['fuses'] as FuseSlot[] | undefined) ?? [];

const wayCount = (node: DiagramNode): number => WAY_COUNTS[node.componentId] ?? describeNode(node).slotCapacity ?? 0;

const hasWayLayout = (node: DiagramNode): boolean => !NO_WAY_LAYOUT.has(node.componentId) && (node.componentId in WAY_COUNTS || (describeNode(node).slotCapacity ?? 0) > 0);

const stylesOf = (componentId: string, family: string | null): FuseStyle[] =>
	family ? (COMPONENT_FAMILY_TYPES[componentId]?.[family] ?? FAMILY_TYPES[family] ?? []).flatMap((id) => TYPES[id] ?? []) : [];

const slotNodeIds = (slot: FuseSlot): string[] => (slot.groupedNodeIds?.length ? slot.groupedNodeIds : slot.connectedNodeId ? [slot.connectedNodeId] : []);

/** The way each slot sits on, for boards with numbered ways: where it's wired, or the next free way. */
function wayAssignments(node: DiagramNode, wires: DiagramWire[]): (number | undefined)[] {
	const slots = slotsOf(node);
	if (!hasWayLayout(node)) return slots.map(() => undefined);
	const count = wayCount(node);
	const independent = new Set(MODEL_INDEPENDENT[node.componentId]?.[String(node.data['model'] ?? '')] ?? INDEPENDENT[node.componentId] ?? []);
	const wiredTo = new Map<number, string[]>();
	for (const port of node.ports) {
		if (port.type !== 'DC+' || port.role !== 'out' || port.ordinal === undefined) continue;
		wiredTo.set(
			port.ordinal,
			wires.flatMap((wire) => (wire.sourceNodeId === node.id && wire.sourcePortId === port.id ? [wire.targetNodeId] : wire.targetNodeId === node.id && wire.targetPortId === port.id ? [wire.sourceNodeId] : []))
		);
	}
	const taken = new Set<number>();
	const assigned = slots.map((slot) => {
		if (slot.position === undefined || slot.position === null || taken.has(slot.position)) return undefined;
		taken.add(slot.position);
		return slot.position;
	});
	slots.forEach((slot, index) => {
		if (assigned[index] !== undefined) return;
		const ids = [slot.connectedNodeId, ...(slot.groupedNodeIds ?? [])].filter(Boolean);
		const way = [...wiredTo].find(([number, nodes]) => !taken.has(number) && !independent.has(number) && nodes.some((id) => ids.includes(id)))?.[0];
		if (way !== undefined) {
			assigned[index] = way;
			taken.add(way);
		}
	});
	const natural = Array.from({ length: count }, (_, index) => index + 1);
	const order = FILL_ORDER[node.componentId];
	const free = [
		...[...wiredTo]
			.filter(([number, nodes]) => nodes.length > 0 && !independent.has(number))
			.map(([number]) => number)
			.sort((a, b) => a - b),
		...(order ? [...order, ...natural.filter((way) => !order.includes(way))] : natural).filter((way) => !independent.has(way))
	];
	slots.forEach((_, index) => {
		if (assigned[index] !== undefined) return;
		const way = free.find((candidate) => !taken.has(candidate) && candidate <= count);
		if (way !== undefined) {
			assigned[index] = way;
			taken.add(way);
		}
	});
	return assigned;
}

/** The way number of every slot, falling back to its place in the list where the board has no numbered ways. */
export function slotWays(node: DiagramNode, wires: DiagramWire[]): number[] {
	const assigned = wayAssignments(node, wires);
	return slotsOf(node).map((slot, index) => assigned[index] ?? slot.position ?? index + 1);
}

export interface SlotRow {
	index: number;
	position: number | undefined;
	label: string | undefined;
}

const portWayName = (port: DiagramNode['ports'][number]): string => port.label || port.marking || `OUT ${port.ordinal} +`;

const wayPort = (node: DiagramNode, way: number) => node.ports.find((port) => port.type === 'DC+' && port.role === 'out' && port.ordinal === way);

/** What a way is called, for saying where a fuse will move to. */
export function wayName(node: DiagramNode, way: number): string {
	const port = wayPort(node, way);
	return port ? portWayName(port) : `way ${way}`;
}

/** The board's slots in way order, each named after its terminal. Null where the board has no numbered ways. */
export function slotRows(node: DiagramNode, wires: DiagramWire[]): SlotRow[] | null {
	if (!hasWayLayout(node)) return null;
	return wayAssignments(node, wires)
		.map((position, index) => {
			const port = position === undefined ? undefined : wayPort(node, position);
			return { index, position, label: port ? portWayName(port) : position === undefined ? undefined : `Position ${position}` };
		})
		.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.index - b.index);
}

function familyOfSlot(doc: DiagramDoc, node: DiagramNode, slot: FuseSlot, way: number | undefined): string | null {
	return slotFuseFamily(doc, node.id, slotNodeIds(slot), way);
}

const isElectronicWay = (componentId: string, way: number | undefined): boolean => ELECTRONIC_TRIP.has(componentId) || (way !== undefined && !!ELECTRONIC_POSITIONS[componentId]?.includes(way));

/** The fuse types a slot can take, including those that need it to move to a way of another family. */
export function fuseStyleOptions(doc: DiagramDoc, node: DiagramNode, slotIndex: number): FuseStyleOption[] {
	const slots = slotsOf(node);
	const slot = slots[slotIndex];
	if (!slot) return [];
	const ways = slotWays(node, doc.wires);
	const way = ways[slotIndex];
	if (isElectronicWay(node.componentId, way)) return [];
	const family = familyOfSlot(doc, node, slot, way);
	const options: FuseStyleOption[] = stylesOf(node.componentId, family).map((style) => ({ style }));
	const independent = new Set(INDEPENDENT[node.componentId] ?? []);
	const boardWays = Array.from({ length: wayCount(node) }, (_, index) => index + 1)
		.filter((number) => !independent.has(number))
		.map((number) => ({ number, family: slotFuseFamily(doc, node.id, [], number) }));
	const others = [...new Set(boardWays.map((item) => item.family))].filter((item): item is string => !!item && item !== family);
	const firstOther = boardWays.find((item) => item.family && item.family !== family);
	if (others.length === 0 || !firstOther) return options;
	const wiredElsewhere = slotNodeIds(slot).length > 0 && familyOfSlot(doc, node, slot, firstOther.number) === family;
	const ownTag = stylesOf(node.componentId, family)[0]?.tag;
	const occupied = new Set(ways.filter((_, index) => index !== slotIndex));
	for (const other of others) {
		const styles = stylesOf(node.componentId, other);
		const target = boardWays.find((item) => item.family === other && !occupied.has(item.number));
		const unavailable = wiredElsewhere ? `Its wire is on ${ownTag ? `a ${ownTag} way` : 'another way'}` : target ? undefined : `No free ${styles[0]?.tag ?? ''} way`;
		for (const style of styles) options.push(unavailable ? { style, unavailable } : { style, moveTo: target?.number as number });
	}
	return options;
}

/** Keeps a rating when the new family sells it, or takes the nearest size below. */
function ratingInFamily(amp: string, family: string): string {
	const ratings = FAMILY_RATINGS[family];
	const value = parseFloat(amp);
	if (!ratings?.length || !Number.isFinite(value) || ratings.includes(value)) return amp;
	return `${[...ratings].reverse().find((rating) => rating <= value) ?? ratings[0]}A`;
}

/** What choosing an option changes on the slot. The family's first type is the default, so isn't stored. */
export function fuseStylePatch(doc: DiagramDoc, node: DiagramNode, slotIndex: number, option: FuseStyleOption): Partial<FuseSlot> {
	const slot = slotsOf(node)[slotIndex] as FuseSlot;
	const family = option.moveTo !== undefined ? option.style.family : familyOfSlot(doc, node, slot, slotWays(node, doc.wires)[slotIndex]);
	const style = stylesOf(node.componentId, family)[0]?.id === option.style.id ? undefined : option.style.id;
	if (option.moveTo === undefined) return { style };
	return { style, position: option.moveTo, ...(slot.amp ? { amp: ratingInFamily(slot.amp, option.style.family) } : {}) };
}
