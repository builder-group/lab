import { snapToGrid } from '../operations';
import type { OldWire } from './geometry-fixes';
import oldParts from './old-parts.json';

/**
 * A connector from before it was drawn as two halves is split into them as it loads. The male half
 * keeps the part's id, the female takes `<id>-left` and the wires on the left, and a seat holds them
 * together.
 */

type OldPort = { id: string; type?: string; ordinal?: number; placement?: { side?: string; offset?: number; local?: unknown }; [key: string]: unknown };
export type OldPlugNode = { id: string; x?: number; y?: number; ports?: OldPort[]; data?: Record<string, unknown>; [key: string]: unknown };
type OldPlugWire = OldWire & { sourcePortId?: string; targetPortId?: string };

interface HalfTable {
	offsets: { left: (number | null)[]; right: (number | null)[] };
	data: Record<string, unknown>;
}
interface PlugPart {
	defaultModelId: string;
	models: Record<string, { male: HalfTable; female: HalfTable; seat: { x: number; y: number } }>;
}

const PLUGS = oldParts.plugs as unknown as Record<string, PlugPart>;

const sideOf = (port: OldPort): string | undefined => port.placement?.side;
const onSide = (ports: OldPort[], side: string): OldPort[] => ports.filter((port) => sideOf(port) === side && !port.placement?.local);

/** Ports of one type are numbered in order when they aren't already. */
function numbered(ports: OldPort[]): OldPort[] {
	const counts = new Map<string, number>();
	return ports.map((port) => {
		const key = String(port.type);
		const count = (counts.get(key) ?? 0) + 1;
		counts.set(key, count);
		return { ...port, ordinal: port.ordinal ?? count };
	});
}

const spread = (ports: OldPort[], offsets: (number | null)[] | undefined): OldPort[] =>
	offsets?.length ? ports.map((port, index) => ({ ...port, placement: { ...port.placement, offset: offsets[index] ?? undefined } as OldPort['placement'] })) : ports;

const mates = (ports: OldPort[], side: string): OldPort[] => ports.map((port) => ({ ...port, id: `${port.id}-mate`, placement: { ...port.placement, side } }));

const sizeOf = (node: OldPlugNode): { width: number; height: number } => ({ width: Number(node.data?.['width']) || 0, height: Number(node.data?.['height']) || 0 });
const centreOf = (node: OldPlugNode) => {
	const { width, height } = sizeOf(node);
	return { x: (node.x ?? 0) + width / 2, y: (node.y ?? 0) + height / 2 };
};

function halvesOf(node: OldPlugNode, part: PlugPart): { female: OldPlugNode; male: OldPlugNode } {
	const model = part.models[String(node.data?.['model'] ?? '')] ?? part.models[part.defaultModelId];
	if (!model) throw new Error(`No halves for ${String(node.data?.['componentId'])}`);
	const ports = node.ports ?? [];
	const left = numbered(onSide(ports, 'left'));
	const right = numbered(onSide(ports, 'right'));
	const faced = right.length > 0 ? right : left;
	const others = ports.filter((port) => !left.some((one) => one.id === port.id) && !right.some((one) => one.id === port.id));
	const centre = centreOf(node);
	const male: OldPlugNode = { ...node, ports: [...spread(mates(faced, 'left'), model.male.offsets.left), ...spread(right, model.male.offsets.right), ...others], data: { ...node.data, ...model.male.data } };
	const female: OldPlugNode = { ...node, id: `${node.id}-left`, ports: [...spread(left, model.female.offsets.left), ...spread(mates(faced, 'right'), model.female.offsets.right)], data: { ...node.data, ...model.female.data } };
	const femaleSize = sizeOf(female);
	const start = { x: centre.x - femaleSize.width / 2, y: centre.y - femaleSize.height / 2 };
	const seated = { x: snapToGrid(start.x + model.seat.x), y: snapToGrid(start.y + model.seat.y) };
	const from = centreOf({ ...female, ...start });
	const to = centreOf({ ...male, ...seated });
	const reach = Math.hypot(to.x - from.x, to.y - from.y) || 1;
	const share = (femaleSize.width / 2 + reach + sizeOf(male).width / 2 - femaleSize.width) / 2 / reach;
	const femaleAt = {
		x: snapToGrid(start.x + centre.x - (from.x + (to.x - from.x) * share)),
		y: snapToGrid(start.y + centre.y - (from.y + (to.y - from.y) * share))
	};
	return {
		female: { ...female, ...femaleAt },
		male: { ...male, x: seated.x + (femaleAt.x - start.x), y: seated.y + (femaleAt.y - start.y) }
	};
}

const facing = (node: OldPlugNode) => ({ rotation: node.data?.['rotation'], flipHorizontal: node.data?.['flipHorizontal'], flipVertical: node.data?.['flipVertical'] });

/** A half of a turned connector goes where the turn takes it. */
function turned(half: OldPlugNode, node: OldPlugNode, about: { x: number; y: number }): OldPlugNode {
	const centre = centreOf(half);
	const angle = ((Number(node.data?.['rotation'] ?? 0) % 360) * Math.PI) / 180;
	const dx = (centre.x - about.x) * (node.data?.['flipHorizontal'] ? -1 : 1);
	const dy = (centre.y - about.y) * (node.data?.['flipVertical'] ? -1 : 1);
	const { width, height } = sizeOf(half);
	return {
		...half,
		x: about.x + dx * Math.cos(angle) - dy * Math.sin(angle) - width / 2,
		y: about.y + dx * Math.sin(angle) + dy * Math.cos(angle) - height / 2,
		data: { ...half.data, ...facing(node) }
	};
}

interface OldFuse {
	connectedNodeId?: string;
	groupedNodeIds?: string[];
	[key: string]: unknown;
}

/** A fuse feeding only the left of a split connector follows it to the female half. */
function followFuses(nodes: OldPlugNode[], wires: OldPlugWire[], nodeId: string, leftIds: Set<string>): OldPlugNode[] {
	const onLeft = (wire: OldPlugWire) => leftIds.has(String(wire.sourceNodeId === nodeId ? wire.sourcePortId : wire.targetPortId));
	const touching = wires.filter((wire) => wire.sourceNodeId === nodeId || wire.targetNodeId === nodeId);
	if (!touching.some(onLeft)) return nodes;
	const across = new Set(touching.filter(onLeft).map((wire) => String(wire.sourceNodeId === nodeId ? wire.targetNodeId : wire.sourceNodeId)));
	const isAllLeft = touching.every(onLeft);
	const swap = (id: string | undefined) => (id === nodeId ? `${nodeId}-left` : id);
	return nodes.map((node) => {
		const fuses = node.data?.['fuses'] as OldFuse[] | undefined;
		const refers = (fuse: OldFuse) => fuse.connectedNodeId === nodeId || fuse.groupedNodeIds?.includes(nodeId);
		if (!fuses?.some(refers) || !(isAllLeft || across.has(node.id))) return node;
		return {
			...node,
			data: {
				...node.data,
				fuses: fuses.map((fuse) => {
					if (!refers(fuse)) return fuse;
					return { ...fuse, connectedNodeId: swap(fuse.connectedNodeId), ...(fuse.groupedNodeIds ? { groupedNodeIds: fuse.groupedNodeIds.map((id) => swap(id) as string) } : {}) };
				})
			}
		};
	});
}

export function splitOldPlugs<N extends OldPlugNode, W extends OldPlugWire>(nodes: N[], wires: W[]): { nodes: N[]; wires: W[] } {
	let currentNodes: OldPlugNode[] = nodes;
	let currentWires: OldPlugWire[] = wires;
	for (const node of nodes) {
		const part = PLUGS[String(node.data?.['componentId'] ?? '')];
		if (!part || node.data?.['plugHalf']) continue;
		const leftIds = new Set(onSide(node.ports ?? [], 'left').map((port) => port.id));
		const upright = { ...node, data: { ...node.data, rotation: 0, flipHorizontal: false, flipVertical: false } };
		const halves = halvesOf(upright, part);
		const isTurned = !!(node.data?.['rotation'] || node.data?.['flipHorizontal'] || node.data?.['flipVertical']);
		const about = centreOf(node);
		const female = isTurned ? turned(halves.female, node, about) : { ...halves.female, data: { ...halves.female.data, ...facing(node) } };
		const male = isTurned ? turned(halves.male, node, about) : { ...halves.male, data: { ...halves.male.data, ...facing(node) } };
		const byNumber = (a: OldPort, b: OldPort) => (a.ordinal ?? 0) - (b.ordinal ?? 0);
		const maleFace = (male.ports ?? []).filter((port) => sideOf(port) === 'left').sort(byNumber);
		const femaleFace = (female.ports ?? []).filter((port) => sideOf(port) === 'right').sort(byNumber);
		const joins = maleFace.slice(0, femaleFace.length).map((port, index) => ({
			id: `${node.id}-plug-${index + 1}`,
			sourceNodeId: male.id,
			sourcePortId: port.id,
			targetNodeId: female.id,
			targetPortId: (femaleFace[index] as OldPort).id,
			midpoints: [],
			routingMode: 'auto',
			connectionType: 'direct'
		}));
		currentNodes = followFuses(currentNodes, currentWires, node.id, leftIds).flatMap((candidate) => (candidate.id === node.id ? [female, male] : [candidate]));
		currentWires = [
			...currentWires.map((wire) => {
				const source = wire.sourceNodeId === node.id && leftIds.has(String(wire.sourcePortId));
				const target = wire.targetNodeId === node.id && leftIds.has(String(wire.targetPortId));
				return source || target ? { ...wire, ...(source ? { sourceNodeId: female.id } : {}), ...(target ? { targetNodeId: female.id } : {}) } : wire;
			}),
			...joins
		];
	}
	return { nodes: currentNodes as N[], wires: currentWires as W[] };
}
