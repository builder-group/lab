import { rejudgeJoints, reseatChain } from '../joint-faces';
import { snapToGrid } from '../operations';
import type { DiagramNode, DiagramWire } from '../types';
import data from './geometry-data.json';
import oldParts from './old-parts.json';

/**
 * Load-time fixes for how an old drawing's parts were sized and where their terminals sat,
 * per era of the artwork. They work on the file as it was written, before it becomes a current document.
 */

interface Placement {
	side?: string;
	offset?: number;
	local?: unknown;
}

interface OldPort {
	id: string;
	type?: string;
	role?: string;
	ordinal?: number;
	custom?: unknown;
	index?: number;
	placement?: Placement;
	[key: string]: unknown;
}

interface OldNode {
	id: string;
	type: string;
	x?: number;
	y?: number;
	ports?: OldPort[];
	data?: Record<string, unknown>;
	[key: string]: unknown;
}

interface Size {
	width: number;
	height: number;
}

interface OffsetMove {
	side: string;
	old: number;
	next: number;
}

interface BlockPort {
	type: string;
	role: string | null;
	ordinal: number | null;
	placement: Placement;
	index: number;
}

type OldSize = [number, number, Record<string, number[]>?];

const OLD_SIZES = data.oldSizes as unknown as Record<string, OldSize>;
const SHAPES = data.shapes as Record<string, { aspectRatio: number; width?: number; height?: number }>;
const KEEPS_SIZE = new Set(data.keepsSize);
const BOARD_RANGE = new Set(data.boardRange);
const DIN_MOUNTS = new Set(data.dinMounts);
const COMB_BUSBARS = new Set(data.combBusbars);
const POWERBAR_MODELS = data.powerbarModels as Record<string, Size>;
const OLD_COMMON_BUS = data.oldCommonBus as Record<string, { model: string; oldWidth: number }>;
const COMMON_BUS_SIZES = data.commonBusSizes as Record<string, Size>;
const COMMON_BUS_PORTS = data.commonBusPorts as Record<string, { feed: number; outputs: number[] }>;
const BLADE_COUNTS = data.bladeCounts as Record<string, number>;
const BLADE_OFFSETS = data.bladeOffsets as Record<string, OffsetMove[]>;
const COMMON_BUS_OFFSETS = data.commonBusOffsets as Record<string, OffsetMove[]>;
const BLOCK_SIZES = data.blocks.sizes as Record<string, Size>;
const BLOCK_OLD_WIDTHS = data.blocks.oldWidths as Record<string, number>;
const BLOCK_STYLES = data.blocks.styles as Record<string, string>;
const BLOCK_OFFSETS = new Set(data.blocks.offsets);
const BLOCK_PORTS = data.blocks.ports as Record<string, BlockPort[]>;
const BLOCK_NAMES = data.blocks.names as Record<string, string>;
const { feeds: FUSE_BOX_FEEDS, feedsNow: FUSE_BOX_FEEDS_NOW, returns: FUSE_BOX_RETURNS, returnsNow: FUSE_BOX_RETURNS_NOW, bottom: FUSE_BOX_BOTTOM } = data.fuseBox;

const POWERBAR = 'blue-sea-powerbar';
const COMMON_BUS = 'blue-sea-common-bus-fuse-block';
const CLB = 'blue-sea-clb-block';
const ST_BLADE = 'blue-sea-st-blade-fuse-block';
const OLD_ST_BLADE = 'blue-sea-5026';
const FUSE_BOX = 'dc-fuse-box';
const MAX_RATING = 'max-rating';
const MAX_CIRCUIT_RATING = 'max-circuit-rating';
const LISTED_BLOCK_SIZES: [number, number][] = [
	[260, 180],
	[206.25, 275],
	[179, 241],
	[177.2152, 280]
];
const SAME_OFFSET = 6e-4;
const SAME_ASPECT = 0.01;
const LISTED_SIZE = 0.51;
const LISTED_SIZE_SCALED = 1;
const SHAPE_TYPES = new Set(['rect', 'circle', 'triangle', 'line', 'text', 'area', 'image']);

const atDifference = (start: number | undefined, from: number, to: number): number => snapToGrid((start ?? 0) + (from - to) / 2);
const near = (a: number, b: number, within: number): boolean => Math.abs(a - b) <= within;
const sizeOf = (node: OldNode): { width: number; height: number } => ({ width: Number(node.data?.['width']) || 0, height: Number(node.data?.['height']) || 0 });

/** The same area of drawing, at a proportion it should have had. */
function fitAspect(width: number, height: number, aspect: number): Size {
	const current = width / height;
	if ((current > 1.02 && aspect < 0.9) || (current < 0.98 && aspect > 1.1)) {
		return current > aspect ? { width: height * aspect, height } : { width, height: width / aspect };
	}
	const longest = Math.max(width, height);
	return aspect >= 1 ? { width: longest, height: longest / aspect } : { width: longest * aspect, height: longest };
}

function fixPowerbar(node: OldNode): OldNode {
	const d = node.data ?? {};
	if (d['componentId'] !== POWERBAR || d['freeAspect']) return node;
	const { width, height } = sizeOf(node);
	if (!width || !height) return node;
	const model = POWERBAR_MODELS[String(d['model'])] ?? data.powerbarDefault;
	const aspect = model.width / model.height;
	if (near(width / height / aspect, 1, SAME_ASPECT)) {
		const stored = typeof d['shapeAspect'] === 'number' ? d['shapeAspect'] : SHAPES[POWERBAR]?.aspectRatio;
		return stored !== undefined && Math.abs(stored - aspect) < 1e-9 ? node : { ...node, data: { ...d, shapeAspect: aspect } };
	}
	const isListed = data.oldPowerbars.some(([w, h]) => near(width, w as number, 0.51) && near(height, h as number, 0.51));
	const size = isListed ? { width: model.width, height: model.height } : fitAspect(width, height, aspect);
	return { ...node, x: atDifference(node.x, width, size.width), y: atDifference(node.y, height, size.height), data: { ...d, ...size, shapeAspect: aspect } };
}

/** Two old fuse blocks became models of the ST Blade block. */
function fixOldBladeBlock(node: OldNode): OldNode {
	const d = node.data;
	if (d?.['componentId'] === OLD_ST_BLADE) {
		return {
			...node,
			data: { ...d, componentId: ST_BLADE, brandShape: ST_BLADE, model: 'bluesea-5026', modelName: BLOCK_NAMES['5026'], subtitle: d['subtitle'] ?? BLOCK_NAMES['5026'], hasNegativeBus: true, label: d['label'] === '5026 Fuse Block' ? 'ST Blade Fuse Block' : d['label'] }
		};
	}
	if (d?.['componentId'] !== COMMON_BUS) return node;
	if (d['model'] && d['model'] !== 'bluesea-5037') return d['label'] === 'Common Source Fuse Block' ? { ...node, data: { ...d, label: 'ST Blade Compact Fuse Block' } } : node;
	const properties = ((d['properties'] as { id: string; userEdited?: boolean }[] | undefined) ?? []).map((property) => (property.id.startsWith(MAX_RATING) && !property.userEdited ? { ...property, value: '40 A' } : property));
	return {
		...node,
		data: {
			...d,
			componentId: ST_BLADE,
			brandShape: ST_BLADE,
			model: 'bluesea-5037',
			modelName: BLOCK_NAMES['5037'],
			subtitle: d['subtitle'] ?? BLOCK_NAMES['5037'],
			hasNegativeBus: false,
			bladeCount: 6,
			[MAX_RATING]: 40,
			properties: properties.some((property) => property.id.startsWith(MAX_CIRCUIT_RATING)) ? properties : [...properties, { id: MAX_CIRCUIT_RATING, name: 'Max Circuit Rating', value: '30 A', visible: true, isDefault: true }],
			label: d['label'] === 'Common Source Fuse Block' ? 'ST Blade Fuse Block' : d['label']
		}
	};
}

function fixCommonBus(node: OldNode): OldNode {
	const d = node.data ?? {};
	if (d['componentId'] !== COMMON_BUS) return node;
	const old = OLD_COMMON_BUS[String(d['model'] ?? '')];
	if (!old || d['socketStyle'] === old.model) return node;
	const { feed, outputs } = COMMON_BUS_PORTS[old.model] as { feed: number; outputs: number[] };
	const ports = node.ports?.map((port) => {
		if (typeof port.placement?.offset === 'number') return port;
		const offset = port.role === 'in' ? feed : port.role === 'out' && port.ordinal ? outputs[port.ordinal - 1] : undefined;
		return offset === undefined ? port : { ...port, placement: { ...port.placement, offset } };
	});
	const { width, height } = sizeOf(node);
	const withPorts = ports ? { ports } : {};
	if (!width || !height || d['freeAspect']) return { ...node, ...withPorts, data: { ...d, socketStyle: old.model } };
	const target = COMMON_BUS_SIZES[old.model] as Size;
	const scale = width / old.oldWidth;
	const size = { width: target.width * scale, height: target.height * scale };
	return { ...node, x: atDifference(node.x, width, size.width), y: atDifference(node.y, height, size.height), ...withPorts, data: { ...d, ...size, socketStyle: old.model, shapeAspect: target.width / target.height } };
}

const blockPortKey = (port: { type?: string | undefined; role?: string | null | undefined; ordinal?: number | null | undefined }): string => `${port.type}|${port.role ?? ''}|${port.role === 'in' ? '' : (port.ordinal ?? '')}`;

const isOldBlockSpot = (port: OldPort): boolean => {
	const { side, offset, local } = port.placement ?? {};
	if (local) return false;
	return side === 'top' || side === 'bottom' || offset === undefined || BLOCK_OFFSETS.has(Math.round(offset * 1000) / 1000);
};

/** Terminals on the block's drawing of the day move to where this model has them. */
function placeBlockPorts(ports: OldPort[], style: string): OldPort[] {
	const open = new Map<string, BlockPort[]>();
	for (const port of BLOCK_PORTS[style] ?? []) open.set(blockPortKey(port), [...(open.get(blockPortKey(port)) ?? []), port]);
	const take = (port: OldPort, test: (candidate: BlockPort) => boolean): BlockPort | undefined => {
		const list = open.get(blockPortKey(port));
		const found = list?.find(test);
		if (found) list?.splice(list.indexOf(found), 1);
		return found;
	};
	return ports.map((port) => {
		if (port.custom || !isOldBlockSpot(port)) return port;
		const found = take(port, (candidate) => candidate.placement.side === port.placement?.side) ?? take(port, () => true);
		return found ? { ...port, placement: { ...found.placement }, index: found.index } : port;
	});
}

function fixBladeBlock(node: OldNode): OldNode {
	const d = node.data ?? {};
	if (d['componentId'] !== ST_BLADE || d['socketStyle'] || d['portRolesPending'] === true || !Array.isArray(node.ports)) return node;
	const style = BLOCK_STYLES[String(d['model'] ?? '')] ?? '5026';
	let source = node.ports;
	if (style === '5037') {
		const feeds = source.filter((port) => port.type === 'DC+' && port.role === 'in');
		if (feeds.length === 1 && feeds[0]?.ordinal != null) {
			const { ordinal: _ordinal, ...feed } = feeds[0];
			source = source.map((port) => (port === feeds[0] ? feed : port));
		}
	}
	const ports = placeBlockPorts(source, style);
	const target = BLOCK_SIZES[style] as Size;
	const aspect = target.width / target.height;
	const { width, height } = sizeOf(node);
	if (!width || !height || d['freeAspect'] || Math.abs(width / height - aspect) < SAME_ASPECT) {
		return { ...node, ports, data: { ...d, socketStyle: style, ...(d['freeAspect'] ? {} : { shapeAspect: aspect }) } };
	}
	const isListed = LISTED_BLOCK_SIZES.some(([w, h]) => near(width, w, 1) && near(height, h, 1));
	const scale = isListed ? 1 : width / (BLOCK_OLD_WIDTHS[style] as number);
	const size = { width: target.width * scale, height: target.height * scale };
	return { ...node, x: atDifference(node.x, width, size.width), y: atDifference(node.y, height, size.height), ports, data: { ...d, ...size, socketStyle: style, shapeAspect: aspect } };
}

/** Sockets whose artwork changed: an offset from the old table becomes the same socket's new one. */
function fixSocketOffsets(node: OldNode): OldNode {
	const d = node.data;
	if (!d || !Array.isArray(node.ports)) return node;
	let moves: OffsetMove[] | undefined;
	if (d['componentId'] === CLB) moves = BLADE_OFFSETS[`${BLADE_COUNTS[String(d['bladeCount'] ?? 12)]}|${d['hasNegativeBus'] === false ? 'without' : 'with'}`];
	else if (d['componentId'] === COMMON_BUS) moves = COMMON_BUS_OFFSETS[d['socketStyle'] === '5046' ? '5046' : '5045'];
	if (!moves) return node;
	const table = moves;
	let changed = false;
	const ports = node.ports.map((port) => {
		const { side, offset, local } = port.placement ?? {};
		if (port.custom || local || offset === undefined) return port;
		const move = table.find((candidate) => candidate.side === side && Math.abs(candidate.old - offset) < SAME_OFFSET);
		if (!move || Math.abs(move.next - offset) < SAME_OFFSET) return port;
		changed = true;
		return { ...port, placement: { ...port.placement, offset: move.next } };
	});
	return changed ? { ...node, ports } : node;
}

const offsetIn = (list: number[], offset: number): number => list.findIndex((candidate) => Math.abs(candidate - offset) < SAME_OFFSET);

function fixFuseBoxPort(port: OldPort): OldPort {
	const { side, offset, local } = port.placement ?? {};
	if (port.custom || local) return port;
	if (side === 'top') return port.type === 'DC+' && port.role === 'in' ? { ...port, placement: { ...port.placement, side: 'bottom' } } : port;
	if (side === 'bottom') return port.type === 'DC-' && offsetIn(FUSE_BOX_BOTTOM, offset ?? 0.5) >= 0 ? { ...port, placement: { ...port.placement, side: 'top' } } : port;
	if (offset === undefined) return port;
	const isFeed = port.type === 'DC+';
	const found = isFeed || port.type === 'DC-' ? offsetIn(isFeed ? FUSE_BOX_FEEDS : FUSE_BOX_RETURNS, offset) : -1;
	if (found < 0) return port;
	return { ...port, placement: { ...port.placement, offset: (isFeed ? FUSE_BOX_FEEDS_NOW : FUSE_BOX_RETURNS_NOW)[found] as number } };
}

function fixFuseBox(node: OldNode): OldNode {
	if (node.data?.['componentId'] !== FUSE_BOX || !Array.isArray(node.ports)) return node;
	const ports = node.ports.map(fixFuseBoxPort);
	return ports.every((port, index) => port === node.ports?.[index]) ? node : { ...node, ports };
}

const aspectOf = (node: OldNode): number | undefined => {
	const d = node.data ?? {};
	if (d['freeAspect']) return undefined;
	const stored = d['shapeAspect'];
	if (typeof stored === 'number' && Number.isFinite(stored) && stored > 0) return stored;
	if (d['componentId'] === 'consumer-unit' && dinGeneration(node) < din.version && d['width'] && d['height']) return Number(d['width']) / Number(d['height']);
	return SHAPES[String(d['componentId'])]?.aspectRatio;
};

/** A size that's on the list for the part, as it was once drawn, and the size that replaced it. */
function listedOldSize(node: OldNode, aspect: number | undefined): { width: number; height: number; shapeAspect?: number } | undefined {
	const d = node.data ?? {};
	if (d['freeAspect']) return undefined;
	const old = OLD_SIZES[String(d['componentId'] ?? '')];
	const { width, height } = sizeOf(node);
	if (!old || !width || !height) return undefined;
	const forModel = d['model'] ? old[2]?.[String(d['model'])] : undefined;
	const [oldWidth, oldHeight] = (forModel ?? old) as [number, number];
	const scaledOld = aspect ? fitAspect(oldWidth, oldHeight, aspect) : undefined;
	const scaledNow = aspect ? fitAspect(width, height, aspect) : { width, height };
	const isListed = (near(width, oldWidth, LISTED_SIZE) && near(height, oldHeight, LISTED_SIZE)) || (!!scaledOld && near(scaledNow.width, scaledOld.width, LISTED_SIZE_SCALED) && near(scaledNow.height, scaledOld.height, LISTED_SIZE_SCALED));
	if (!isListed) return undefined;
	if (forModel?.length === 4) return { width: forModel[2] as number, height: forModel[3] as number, shapeAspect: (forModel[2] as number) / (forModel[3] as number) };
	const shape = SHAPES[String(d['componentId'])];
	return shape?.width && shape.height ? { width: shape.width, height: shape.height } : undefined;
}

const isScaledToModel = (node: OldNode): boolean => {
	const d = node.data ?? {};
	const componentId = String(d['componentId'] ?? '');
	return typeof d['sizeScale'] === 'number' && d['sizeScale'] > 0 && !!d['componentId'] && !d['freeAspect'] && !d['imageData'] && !SHAPE_TYPES.has(node.type) && !KEEPS_SIZE.has(componentId);
};

/** A part drawn at a proportion its artwork doesn't have goes back to the one it does. */
function fixAspect(node: OldNode): OldNode {
	const d = node.data ?? {};
	const componentId = String(d['componentId'] ?? '');
	if (KEEPS_SIZE.has(componentId) || isScaledToModel(node) || (BOARD_RANGE.has(componentId) && !d['freeAspect'])) return node;
	const aspect = aspectOf(node);
	const { width, height } = sizeOf(node);
	const listed = listedOldSize(node, aspect);
	if (listed && (listed.width !== width || listed.height !== height)) {
		const { shapeAspect, ...size } = listed;
		const { shapeAspect: _old, ...rest } = d;
		return { ...node, x: atDifference(node.x, width, size.width), y: atDifference(node.y, height, size.height), data: { ...rest, ...size, ...(shapeAspect === undefined ? {} : { shapeAspect }) } };
	}
	if (!aspect || !width || !height || Math.abs(width / height - aspect) <= SAME_ASPECT) return node;
	const shape = SHAPES[componentId];
	const size = DIN_MOUNTS.has(componentId) && shape?.width && shape.height ? { width: shape.width, height: shape.height } : fitAspect(width, height, aspect);
	return { ...node, x: atDifference(node.x, width, size.width), y: atDifference(node.y, height, size.height), data: { ...d, ...size } };
}

// DIN rails ---------------------------------------------------------------------

const { din } = data;
interface BayZones {
	top: number;
	bay: number;
	bottom: number;
	bars: number | null;
}
const bayHeight = (zones: BayZones): number => zones.top + zones.bay + zones.bottom;
const dinGeneration = (node: OldNode): number => Number(node.data?.['dinGeometry']) || 0;
const isDinComb = (node: OldNode): boolean => din.combs.includes(String(node.data?.['componentId']));
const moduleWidth = (width: number): number => Math.max(1, Math.round(width / din.pitch)) * din.module;

/** Maps a height on the old bay drawing to the same feature on the new one. */
function bayMapper(from: BayZones, to: BayZones, bays: number): (y: number) => number {
	const stops = (zones: BayZones): number[] => [0, zones.top, zones.top + din.joint, zones.top + zones.bay - din.joint, zones.top + zones.bay, ...(zones.bars === null ? [] : [zones.bars]), bayHeight(zones)];
	const toStops = stops(to);
	const pairs = stops(from)
		.map((stop, index): [number, number] => [stop, toStops[index] as number])
		.sort((a, b) => a[0] - b[0]);
	const within = (y: number): number => {
		for (let index = 1; index < pairs.length; index++) {
			const [lowFrom, lowTo] = pairs[index - 1] as [number, number];
			const [highFrom, highTo] = pairs[index] as [number, number];
			if (y <= highFrom) return highFrom === lowFrom ? highTo : lowTo + ((y - lowFrom) * (highTo - lowTo)) / (highFrom - lowFrom);
		}
		return y;
	};
	const fromBay = bayHeight(from);
	const toBay = bayHeight(to);
	return (y) => {
		if (y <= 0) return y;
		const bay = Math.min(bays - 1, Math.floor(y / fromBay));
		const rest = y - bay * fromBay;
		return bay * toBay + (rest <= fromBay ? within(rest) : toBay + rest - fromBay);
	};
}

type Midpoint = { x: number; y: number };
export interface OldWire {
	connectionType?: string | undefined;
	sourceNodeId?: string | undefined;
	targetNodeId?: string | undefined;
	midpoints?: Midpoint[] | undefined;
}

function resizeBays<W extends OldWire>(node: OldNode, from: BayZones, to: BayZones, nodes: OldNode[], wires: W[], moved: Set<string>): { nodes: OldNode[]; wires: W[] } {
	const fromBay = bayHeight(from);
	const height = sizeOf(node).height;
	const bays = Math.max(1, Math.round((height > 0 ? height : fromBay) / fromBay));
	const map = bayMapper(from, to, bays);
	const left = snapToGrid(node.x ?? 0);
	const top = snapToGrid(node.y ?? 0);
	const width = sizeOf(node).width;
	const resized: OldNode = {
		...node,
		...(node.ports
			? {
					ports: node.ports.map((port) => {
						const local = port.placement?.local as { x: number; y: number } | undefined;
						return local ? { ...port, placement: { ...port.placement, local: { ...local, y: map(local.y) } } } : port;
					})
				}
			: {}),
		data: { ...node.data, height: bays * bayHeight(to), dinGeometry: din.version }
	};
	const carried = new Set([node.id]);
	const firstRail = from.top + from.bay / 2;
	const nextNodes = nodes.map((other) => {
		if (other.id === node.id) return resized;
		if (other.data?.['attachedToId'] !== node.id) return other;
		carried.add(other.id);
		moved.add(other.id);
		const centre = snapToGrid(other.y ?? 0) + sizeOf(other).height / 2 - top;
		const rail = Math.min(bays - 1, Math.max(0, Math.round((centre - firstRail) / fromBay))) * fromBay + firstRail;
		return { ...other, y: (other.y ?? 0) + map(rail) - rail };
	});
	const inside = (point: Midpoint): boolean => point.x >= left && point.x <= left + width && point.y >= top && point.y <= top + bays * fromBay;
	const nextWires = wires.map((wire) => {
		if (!(carried.has(String(wire.sourceNodeId)) || carried.has(String(wire.targetNodeId))) || !wire.midpoints?.some(inside)) return wire;
		return { ...wire, midpoints: wire.midpoints.map((point) => (inside(point) ? { ...point, y: top + snapToGrid(map(point.y - top)) } : point)) } as W;
	});
	return { nodes: nextNodes, wires: nextWires };
}

function reseatComb(node: OldNode): OldNode {
	return {
		...node,
		...(node.ports
			? {
					ports: node.ports.map((port) => {
						const local = port.placement?.local as { x: number; y: number } | undefined;
						if (!local) return port;
						return { ...port, placement: { ...port.placement, local: { ...local, x: Math.max(0, Math.floor(local.x / din.pitch)) * din.module + din.module / 2 } } };
					})
				}
			: {}),
		data: { ...node.data, width: moduleWidth(sizeOf(node).width), dinGeometry: din.version }
	};
}

function narrowRail<W extends OldWire>(node: OldNode, nodes: OldNode[], wires: W[], moved: Set<string>): { nodes: OldNode[]; wires: W[] } {
	const insets = (din.railInsets as Record<string, { left?: number; right?: number } | null>)[String(node.data?.['componentId'])];
	const insetLeft = insets?.left ?? 0;
	const insetRight = insets?.right ?? 0;
	const left = snapToGrid(node.x ?? 0);
	const top = snapToGrid(node.y ?? 0);
	const { width, height } = sizeOf(node);
	const railStart = left + insetLeft;
	const modules = Math.max(1, Math.round((width - insetLeft - insetRight) / din.pitch));
	const railEnd = railStart + modules * din.pitch;
	const along = (x: number): number => (x <= railStart ? x : x >= railEnd ? x - modules * (din.pitch - din.module) : railStart + ((x - railStart) * din.module) / din.pitch);
	const slot = (x: number): number => railStart + Math.round((snapToGrid(x) - railStart) / din.pitch) * din.module;
	const carried = new Set([node.id]);
	const nextNodes = nodes.map((other) => {
		if (other.id === node.id) return { ...node, data: { ...node.data, width: insetLeft + insetRight + modules * din.module, dinGeometry: din.version } };
		if (other.data?.['attachedToId'] !== node.id) return other;
		carried.add(other.id);
		moved.add(other.id);
		const seated = { ...other, x: slot(other.x ?? 0), data: { ...other.data, width: moduleWidth(sizeOf(other).width) } };
		return isDinComb(other) ? reseatComb(seated) : seated;
	});
	const inside = (point: Midpoint): boolean => point.x >= left && point.x <= left + width && point.y >= top && point.y <= top + height;
	const nextWires = wires.map((wire) => {
		if (!(carried.has(String(wire.sourceNodeId)) || carried.has(String(wire.targetNodeId))) || !wire.midpoints?.some(inside)) return wire;
		return { ...wire, midpoints: wire.midpoints.map((point) => (inside(point) ? { ...point, x: snapToGrid(along(point.x)) } : point)) } as W;
	});
	return { nodes: nextNodes, wires: nextWires };
}

/** Rails were redrawn at a tighter module pitch and new bay heights. Old drawings move to them. */
function fixDinGeometry<W extends OldWire>(nodes: OldNode[], wires: W[]): { nodes: OldNode[]; wires: W[]; moved: Set<string> } {
	let state = { nodes, wires };
	const moved = new Set<string>();
	for (const node of nodes) {
		const generation = dinGeneration(node);
		if (generation >= din.version) continue;
		const componentId = String(node.data?.['componentId'] ?? '');
		if (componentId === din.panel || componentId === din.enclosure || componentId === din.rail) {
			moved.add(node.id);
			if (generation === 0 && componentId === din.panel) {
				const bar = node.data?.['barPosition'];
				const position = bar === 'top' || bar === 'none' ? bar : 'bottom';
				state = resizeBays(node, din.oldPanel[position], din.newPanel[position], state.nodes, state.wires, moved);
			} else if (generation === 0 && componentId === din.enclosure) {
				state = resizeBays(node, din.oldEnclosure, din.newEnclosure, state.nodes, state.wires, moved);
			}
			const current = state.nodes.find((candidate) => candidate.id === node.id) as OldNode;
			state = narrowRail(current, state.nodes, state.wires, moved);
		} else if (isDinComb(node) && !node.data?.['attachedToId']) {
			moved.add(node.id);
			state = { ...state, nodes: state.nodes.map((candidate) => (candidate.id === node.id ? reseatComb(candidate) : candidate)) };
		}
	}
	return { ...state, moved };
}

/** The rows a host's rail runs along, and how many module slots each has. */
function railRows(host: OldNode, hostId: string): { rows: { x: number; centreY: number }[]; slots: number } {
	const size = sizeOf(host);
	const insets = (din.railInsets as Record<string, { left?: number; right?: number; top?: number; bottom?: number } | null>)[hostId] ?? {};
	const bar = host.data?.['barPosition'];
	const zones = hostId === din.panel ? din.newPanel[bar === 'top' || bar === 'none' ? bar : 'bottom'] : hostId === din.enclosure ? din.newEnclosure : null;
	const pitch = zones ? bayHeight(zones) : size.height;
	const top = zones ? zones.top : (insets.top ?? 0);
	const bottom = zones ? zones.bottom : (insets.bottom ?? 0);
	const left = insets.left ?? 0;
	const right = insets.right ?? 0;
	const count = zones ? Math.max(1, Math.round(size.height / pitch)) : 1;
	const inner = Math.max(0, pitch - top - bottom);
	const rows = Array.from({ length: count }, (_, row) => ({ x: snapToGrid(host.x ?? 0) + left, centreY: snapToGrid(host.y ?? 0) + row * pitch + top + inner / 2 }));
	return { rows, slots: Math.max(1, Math.floor(Math.max(0, size.width - left - right) / din.module)) };
}

const centreSnapped = (node: OldNode) => {
	const { width, height } = sizeOf(node);
	return { x: snapToGrid(node.x ?? 0) + width / 2, y: snapToGrid(node.y ?? 0) + height / 2 };
};
const slotsFor = (node: OldNode): number => Math.max(1, Math.ceil(sizeOf(node).width / din.module));

/** The nearest free slot on a host's rail. */
function freeSlot(host: OldNode, hostId: string, mover: OldNode, nodes: OldNode[]): { x: number; y: number } | null {
	const { rows, slots } = railRows(host, hostId);
	const need = slotsFor(mover);
	if (need > slots) return null;
	const taken = rows.map(() => new Array<boolean>(slots).fill(false));
	for (const other of nodes) {
		if (other.data?.['attachedToId'] !== host.id || other.id === mover.id) continue;
		const centre = centreSnapped(other);
		let row = 0;
		rows.forEach((candidate, index) => {
			if (Math.abs(candidate.centreY - centre.y) < Math.abs((rows[row] as { centreY: number }).centreY - centre.y)) row = index;
		});
		const span = slotsFor(other);
		const start = Math.min(Math.max(Math.round((centre.x - (rows[0] as { x: number }).x) / din.module - span / 2), 0), Math.max(0, slots - span));
		for (let slot = start; slot < start + span && slot < slots; slot++) (taken[row] as boolean[])[slot] = true;
	}
	const own = centreSnapped(mover);
	let best: { x: number; y: number } | null = null;
	let bestDistance = Infinity;
	rows.forEach((row, index) => {
		for (let slot = 0; slot + need <= slots; slot++) {
			let isFree = true;
			for (let at = slot; at < slot + need; at++) if ((taken[index] as boolean[])[at]) isFree = false;
			if (!isFree) continue;
			const x = row.x + (slot + need / 2) * din.module;
			const distance = Math.hypot(x - own.x, row.centreY - own.y);
			if (distance < bestDistance) {
				bestDistance = distance;
				best = { x, y: row.centreY };
			}
		}
	});
	return best;
}

/** Hosts carry their modules on the rail, so a module resized against its artwork sits back in a slot. */
function reseatModules(before: OldNode[], after: OldNode[]): OldNode[] {
	const hosts = new Set<string>();
	after.forEach((node, index) => {
		const hostId = node.data?.['attachedToId'];
		if (typeof hostId === 'string' && node !== before[index] && DIN_MOUNTS.has(String(node.data?.['componentId']))) hosts.add(hostId);
	});
	let nodes = after;
	for (const hostId of hosts) {
		const host = nodes.find((node) => node.id === hostId);
		const kind = String(host?.data?.['componentId']);
		if (!host || (kind !== din.panel && kind !== din.enclosure && kind !== din.rail)) continue;
		const carried = nodes.filter((node) => node.data?.['attachedToId'] === hostId && DIN_MOUNTS.has(String(node.data?.['componentId']))).sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
		for (const mover of carried) {
			const spot = freeSlot(host, kind, mover, nodes);
			if (!spot) continue;
			const centre = centreSnapped(mover);
			const x = snapToGrid((mover.x ?? 0) + spot.x - centre.x);
			const y = snapToGrid((mover.y ?? 0) + spot.y - centre.y);
			if (x === snapToGrid(mover.x ?? 0) && y === snapToGrid(mover.y ?? 0)) continue;
			nodes = nodes.map((node) => (node.id === mover.id ? { ...node, x, y } : node));
		}
	}
	return nodes;
}

// Lynx parts ---------------------------------------------------------------------

interface LynxShape {
	drawnWidth: number;
	drawnHeight: number;
	aspectRatio: number;
}
interface LynxPart {
	shape: LynxShape;
	was: LynxShape;
	models: Record<string, { shape: LynxShape; fixed: LynxShape; socketStyle: string | null; shapeAspect: number | null }>;
}
const LYNX = data.lynx.parts as Record<string, LynxPart>;

interface LynxBars {
	x: number;
	width: number;
	right: number;
	housingCentreFrac: number;
	posBarFrac: number;
	negBarFrac: number;
	drawnWidth: number;
	drawnHeight: number;
	aspectRatio: number;
	was: { drawnWidth: number; drawnHeight: number; aspectRatio: number; housingCentreFrac: number };
}
/** Where the ways and tabs sit on each Lynx part. */
const LYNX_BARS = oldParts.lynx as unknown as { ingot: number; gap: number; tabPitch: number; pairGap: number; pitch: number; spreads: Record<string, number[]>; legacy: { aspectRatio: number; housingCentreFrac: number }; shapes: Record<string, LynxBars> };

const barsOf = (node: OldNode): LynxBars => {
	const componentId = String(node.data?.['componentId'] ?? '');
	const style = node.data?.['socketStyle'];
	return (LYNX_BARS.shapes[`${componentId}:${String(style)}`] ?? LYNX_BARS.shapes[componentId] ?? LYNX_BARS.shapes['victron-lynx-distributor']) as LynxBars;
};

/** Lynx parts go to the size their artwork is drawn at now, unless they've been scaled on purpose. */
function fixLynxSize(node: OldNode, isJoined = false): OldNode {
	const d = node.data ?? {};
	const componentId = String(d['componentId']);
	const part = LYNX[componentId];
	const { width, height } = sizeOf(node);
	if (!part || d['freeAspect'] || !width || !height) return node;
	const model = typeof d['model'] === 'string' ? part.models[d['model']] : undefined;
	const socketed = !d['socketStyle'] && model?.socketStyle ? { socketStyle: model.socketStyle, ...(model.shapeAspect ? { shapeAspect: model.shapeAspect } : {}) } : {};
	const base: OldNode = { ...node, data: { ...d, ...socketed } };
	const current = barsOf(node);
	const now = barsOf(base);
	const was = current.was;
	/** Goes to a new size, with its terminals keeping their places on the busbars. */
	const moveTo = (from: { housingCentreFrac: number }, fromWidth: number, size: Size, snap: boolean): OldNode => {
		const x = (node.x ?? 0) + (width - size.width) / 2;
		const y = (node.y ?? 0) + (height - size.height) / 2;
		const ports = respaceOnBars(componentId, shiftAlongHousing(node.ports ?? [], from, fromWidth, current, size.width), current, size.width);
		return { ...base, x: snap ? snapToGrid(x) : x, y: snap ? snapToGrid(y) : y, ports, data: { ...base.data, width: size.width, height: size.height } };
	};
	const aspect = width / height;
	if (Math.abs(aspect - was.aspectRatio) < 0.001 && Math.abs(aspect - now.aspectRatio) >= 0.001) {
		const scale = isJoined || Math.abs(height - was.drawnHeight) <= 1 ? 1 : height / was.drawnHeight;
		return moveTo(was, width, { width: now.drawnWidth * scale, height: now.drawnHeight * scale }, true);
	}
	if (isScaledToModel(node)) return node;
	const isLegacy = !d['freeAspect'] && Math.abs(aspect - LYNX_BARS.legacy.aspectRatio) <= SAME_ASPECT;
	const from = isLegacy ? LYNX_BARS.legacy : current;
	const differs = (within: number): boolean => Math.abs(width - now.drawnWidth) > within || Math.abs(height - now.drawnHeight) > within;
	if (!differs(1e-6)) return base;
	if (isJoined || !differs(1) || listedOldSize(node, now.aspectRatio)) return moveTo(from, Math.min(width, height * from.aspectRatio), { width: now.drawnWidth, height: now.drawnHeight }, true);
	if (isLegacy) return moveTo(from, width, { width: height * now.aspectRatio, height }, false);
	if (Math.abs(aspect - now.aspectRatio) <= SAME_ASPECT) return base;
	const fitted = fitAspect(width, height, now.aspectRatio);
	return { ...base, x: snapToGrid((node.x ?? 0) + (width - fitted.width) / 2), y: snapToGrid((node.y ?? 0) + (height - fitted.height) / 2), data: { ...base.data, ...fitted } };
}

const LYNX_BUS_LABELS: Record<string, string> = { pos: 'BUS +', neg: 'BUS -' };
const POWER_TYPES = new Set(['DC+', 'DC-']);

type BarPort = { type?: string; role?: string; ordinal?: number; offset?: number };

const portSide = (port: OldPort): string | undefined => port.placement?.side ?? (port['side'] as string | undefined);
const portOffset = (port: OldPort): number | undefined => port.placement?.offset ?? (port['offset'] as number | undefined);
function withOffset(port: OldPort, offset: number): OldPort {
	const { offset: _offset, ...rest } = port;
	return { ...rest, placement: { ...port.placement, side: portSide(port) as string, offset } };
}
const barPort = (port: OldPort): BarPort => ({ ...(port.type ? { type: port.type } : {}), ...(port.role ? { role: port.role as string } : {}), ...(port['ordinal'] !== undefined ? { ordinal: port['ordinal'] as number } : {}) });
const inIndexOrder = (ports: OldPort[]): OldPort[] => [...ports].sort((a, b) => Number(a['index'] ?? 0) - Number(b['index'] ?? 0));

/** Where a fused way sits: a share of the bar, from the part's own drawing. */
const waySpot = (shape: LynxBars, share: number): number => {
	const bar = shape.right - LYNX_BARS.ingot - LYNX_BARS.gap;
	return (LYNX_BARS.gap - shape.x + bar * (0.5 + share)) / shape.width;
};

/** Terminals laid out from the bar tables: a part's two poles side by side at each way, the rest around the centre. */
function tableSpread(shape: LynxBars, table: number[], ports: BarPort[], width: number): number[] {
	const shareOf = (port: BarPort) => (port.ordinal != null && POWER_TYPES.has(String(port.type)) ? table[port.ordinal - 1] : undefined);
	const unlisted = ports.filter((port) => shareOf(port) == null).length;
	const seen = new Map<number, number>();
	let next = 0;
	return ports.map((port) => {
		const share = shareOf(port);
		if (share == null) return shape.housingCentreFrac + ((next++ - (unlisted - 1) / 2) * LYNX_BARS.pitch) / width;
		const position = seen.get(port.ordinal as number) ?? 0;
		seen.set(port.ordinal as number, position + 1);
		return waySpot(shape, share) + ((position - 0.5) * LYNX_BARS.tabPitch) / width;
	});
}

const isPolePair = (a: BarPort | undefined, b: BarPort | undefined): boolean =>
	!!a && !!b && a.ordinal != null && a.ordinal === b.ordinal && a.role === b.role && a.type !== b.type && POWER_TYPES.has(String(a.type)) && POWER_TYPES.has(String(b.type));

/** Terminals spaced evenly around the housing's centre, with pairs of poles closer together. */
function evenSpread(shape: { housingCentreFrac: number }, ports: BarPort[], width: number): number[] {
	if (ports.length === 0) return [];
	const paired = ports.map((port, index) => isPolePair(ports[index - 1], port) || isPolePair(port, ports[index + 1]));
	const along = [0];
	for (let index = 1; index < ports.length; index++) {
		const gap = isPolePair(ports[index - 1], ports[index]) ? LYNX_BARS.pitch : paired[index - 1] || paired[index] ? LYNX_BARS.pairGap : LYNX_BARS.pitch;
		along.push((along[index - 1] as number) + gap);
	}
	const middle = (along[along.length - 1] as number) / 2;
	return along.map((distance) => shape.housingCentreFrac + (distance - middle) / width);
}

const sameOffsets = (offsets: number[], ports: (BarPort & { offset?: number })[]): boolean => offsets.every((offset, index) => typeof ports[index]?.offset === 'number' && Math.abs((ports[index]?.offset as number) - offset) < 1e-6);

/** The bottom terminals move to the bar table's spots if they're where an older layout left them. */
function tableSpotsIfOld(componentId: string, shape: LynxBars, ports: (BarPort & { offset?: number })[], widths: number[], width: number): number[] | null {
	const table = LYNX_BARS.spreads[componentId];
	if (!table || ports.length === 0) return null;
	const isOld = widths.some((candidate) => sameOffsets(ports.map((_, index) => shape.housingCentreFrac + ((index - (ports.length - 1) / 2) * LYNX_BARS.pitch) / candidate), ports) || sameOffsets(evenSpread(shape, ports, candidate), ports));
	if (!isOld) return null;
	const spots = tableSpread(shape, table, ports, width);
	return sameOffsets(spots, ports) ? null : spots;
}

/** Top and bottom terminals keep their distance from the housing's centre as the part changes size. */
function shiftAlongHousing(ports: OldPort[], from: { housingCentreFrac: number }, fromWidth: number, to: { housingCentreFrac: number }, toWidth: number): OldPort[] {
	return ports.map((port) => {
		const side = portSide(port);
		const offset = portOffset(port);
		if ((side !== 'top' && side !== 'bottom') || typeof offset !== 'number') return port;
		const along = (offset - from.housingCentreFrac) * fromWidth;
		return withOffset(port, Math.max(0, Math.min(1, to.housingCentreFrac + along / toWidth)));
	});
}

/** Bottom terminals go back to the bar table's spots, where an older layout left them. */
function respaceOnBars(componentId: string, ports: OldPort[], shape: LynxBars, width: number): OldPort[] {
	const bottom = inIndexOrder(ports.filter((port) => portSide(port) === 'bottom'));
	const offsets = tableSpotsIfOld(componentId, shape, bottom.map((port) => ({ ...barPort(port), ...(typeof portOffset(port) === 'number' ? { offset: portOffset(port) as number } : {}) })), [width, shape.drawnWidth], width);
	if (!offsets) return ports;
	return ports.map((port) => {
		const index = bottom.indexOf(port);
		return index < 0 ? port : withOffset(port, offsets[index] as number);
	});
}

/** Lynx terminals are put on their busbars for each era of the artwork. */
export function fixLynxTerminals(node: OldNode): OldNode {
	const componentId = String(node.data?.['componentId'] ?? '');
	if (!(componentId in LYNX)) return node;
	const shape = barsOf(node);
	const { width: rawWidth, height } = sizeOf(node);
	let isChanged = false;
	const ports = (node.ports ?? []).map((port) => {
		const side = portSide(port);
		const kind = (side === 'left' || side === 'right') && !port.custom ? (port.type === 'DC+' ? 'pos' : port.type === 'DC-' ? 'neg' : null) : null;
		if (!kind) return port;
		const offset = kind === 'pos' ? shape.posBarFrac : shape.negBarFrac;
		const name = port['label'] as string | undefined;
		const label = busLabel(name) === LYNX_BUS_LABELS[kind] ? LYNX_BUS_LABELS[kind] : name;
		if (name === label && portOffset(port) === offset) return port;
		isChanged = true;
		return { ...withOffset(port, offset), ...(label === undefined ? {} : { label }) };
	});
	const isLegacy = !node.data?.['freeAspect'] && !!rawWidth && !!height && Math.abs(rawWidth / height - LYNX_BARS.legacy.aspectRatio) <= SAME_ASPECT;
	const face = isLegacy ? LYNX_BARS.legacy : shape;
	const width = rawWidth && height ? Math.min(rawWidth, height * face.aspectRatio) : rawWidth;
	const table = isLegacy ? undefined : LYNX_BARS.spreads[componentId];
	for (const side of ['top', 'bottom']) {
		const onSide = ports.filter((port) => portSide(port) === side);
		if (!width || onSide.length === 0) continue;
		const ordered = inIndexOrder(onSide);
		const bars = ordered.map(barPort);
		const useTable = side === 'bottom' && table;
		let offsets: number[] | null;
		if (onSide.some((port) => typeof portOffset(port) === 'number')) {
			offsets = useTable ? tableSpotsIfOld(componentId, shape, ordered.map((port, index) => ({ ...bars[index], ...(typeof portOffset(port) === 'number' ? { offset: portOffset(port) as number } : {}) })), [width, shape.drawnWidth], width) : null;
			if (!offsets) continue;
		} else {
			offsets = useTable ? tableSpread(shape, table, bars, width) : evenSpread(face, bars, width);
		}
		const spots = offsets;
		ordered.forEach((port, index) => {
			ports[ports.indexOf(port)] = withOffset(port, spots[index] as number);
		});
		isChanged = true;
	}
	return isChanged ? { ...node, ports } : node;
}

const busLabel = (label: string | undefined): string | undefined => {
	const match = label?.trim().match(/^(?:([+-]) ?bus|bus ?([+-]))$/i);
	const sign = match && (match[1] ?? match[2]);
	return sign ? `BUS ${sign}` : undefined;
};

export const isLynxPart = (componentId: string): boolean => componentId in LYNX;

// Fuse bodies ---------------------------------------------------------------------

const FUSE_OLD_SIZES = data.fuseBodies.oldSizes as Record<string, Size>;
const FUSE_RENAMED = data.fuseBodies.renamed as Record<string, string>;
const FUSE_WIDTHS = data.fuseBodies.widths as Record<string, { width: number; height: number; aspectRatio: number | null }>;
const FUSE_BODIES = new Set(data.fuseBodies.bodies);
const OLD_BODY_WIDTH = 120;
const OLD_BODY_ASPECT = 284 / 68;

function rescaleBody(node: OldNode, holder: string, scale: number): OldNode | null {
	const body = FUSE_WIDTHS[holder];
	if (!body?.aspectRatio || !Number.isFinite(scale) || scale <= 0) return null;
	const width = body.width * scale;
	const height = width / body.aspectRatio;
	const { width: was, height: wasHigh } = sizeOf(node);
	return { ...node, x: atDifference(node.x, was, width), y: atDifference(node.y, wasHigh, height), data: { ...node.data, width, height } };
}

/** Fuse artwork was redrawn, so a body placed against the old drawing keeps its scale on the new one. To run before the part is renamed. */
export function fixFuseBodySize<T extends OldNode>(node: T): T {
	const d = node.data ?? {};
	const componentId = String(d['componentId'] ?? '');
	const holder = FUSE_RENAMED[componentId];
	if (holder) {
		const old = FUSE_OLD_SIZES[componentId];
		const body = FUSE_WIDTHS[holder];
		const width = Number(d['width']) || old?.width || body?.width || 0;
		const height = Number(d['height']) || old?.height || body?.height || 0;
		return (rescaleBody({ ...node, data: { ...d, width, height } }, holder, old?.width ? width / old.width : 1) ?? node) as T;
	}
	const { width, height } = sizeOf(node);
	if (FUSE_BODIES.has(componentId) && !d['freeAspect'] && !d['shapeAspect'] && width && height && Math.abs(width / height - OLD_BODY_ASPECT) <= SAME_ASPECT) {
		return (rescaleBody(node, componentId, width / OLD_BODY_WIDTH) ?? node) as T;
	}
	return node;
}

/** A comb busbar goes with the parts it's joined to, when they all moved together. */
function followJoinedParts(before: OldNode[], after: OldNode[], wires: OldWire[]): OldNode[] {
	const was = new Map(before.map((node) => [node.id, node]));
	const shifts = new Map<string, { dx: number; dy: number }>();
	for (const node of after) {
		if (!COMB_BUSBARS.has(String(node.data?.['componentId']))) continue;
		const moves = wires
			.filter((wire) => wire.connectionType === 'direct' && (wire.sourceNodeId === node.id || wire.targetNodeId === node.id))
			.map((wire) => {
				const otherId = wire.sourceNodeId === node.id ? wire.targetNodeId : wire.sourceNodeId;
				const now = after.find((candidate) => candidate.id === otherId);
				const then = was.get(String(otherId));
				return now && then ? { dx: (now.x ?? 0) - (then.x ?? 0), dy: (now.y ?? 0) - (then.y ?? 0) } : null;
			});
		const [first] = moves;
		if (!first || moves.some((move) => !move)) continue;
		if ((first.dx || first.dy) && moves.every((move) => move?.dx === first.dx && move?.dy === first.dy)) shifts.set(node.id, first);
	}
	if (shifts.size === 0) return after;
	return after.map((node) => {
		const shift = shifts.get(node.id);
		return shift ? { ...node, x: (node.x ?? 0) + shift.dx, y: (node.y ?? 0) + shift.dy } : node;
	});
}

export interface GeometryFixes<T, W> {
	nodes: T[];
	wires: W[];
	/** Parts that moved or changed shape in ways their wires must be routed around again. */
	moved: Set<string>;
}

/** An old node as the joint code reads one. */
const asJointNode = (node: OldNode): DiagramNode =>
	({
		...sizeOf(node),
		id: node.id,
		type: node.type,
		x: node.x ?? 0,
		y: node.y ?? 0,
		componentId: String(node.data?.['componentId'] ?? ''),
		label: String(node.data?.['label'] ?? ''),
		brand: String(node.data?.['brand'] ?? ''),
		hasModels: false,
		shape: null,
		ports: (node.ports ?? []).map((port) => ({ ...port, side: portSide(port) ?? 'left', offset: portOffset(port), ...(port.placement?.local ? { local: port.placement.local } : {}) })),
		data: node.data ?? {}
	}) as unknown as DiagramNode;

/** Runs the geometry fixes over a file's nodes, in the order they build on each other. */
export function fixOldGeometry<T extends OldNode, W extends OldWire>(nodes: T[], wires: W[] = []): GeometryFixes<T, W> {
	const early = nodes.map((node) => fixCommonBus(fixOldBladeBlock(fixPowerbar(node))));
	const ported = early.map((node) => fixFuseBox(fixSocketOffsets(fixBladeBlock(node))));
	const din = fixDinGeometry(ported, wires);
	const judgedWires = rejudgeJoints(din.nodes.map(asJointNode), din.wires);
	const sized = din.nodes.map(fixAspect);
	const seated = sized.some((node, index) => node !== din.nodes[index]) ? reseatModules(din.nodes, sized) : sized;
	const settled = seated.some((node, index) => node !== din.nodes[index]) ? followJoinedParts(din.nodes, seated, judgedWires) : seated;
	const chainOf = (id: string): Set<string> => {
		const chain = new Set([id]);
		const queue = [id];
		while (queue.length > 0) {
			const next = queue.shift();
			for (const wire of judgedWires) {
				if (wire.connectionType !== 'direct') continue;
				const other = wire.sourceNodeId === next ? wire.targetNodeId : wire.targetNodeId === next ? wire.sourceNodeId : undefined;
				if (other && !chain.has(other)) {
					chain.add(other);
					queue.push(other);
				}
			}
		}
		return chain;
	};
	const isFreeLynx = (node: OldNode) => isLynxPart(String(node.data?.['componentId'])) && !node.data?.['freeAspect'];
	const joinedLynx = new Set(settled.filter((node) => isFreeLynx(node) && chainOf(node.id).size > 1).map((node) => node.id));
	const resized = settled.map((node) => {
		const fixed = fixLynxSize(node, joinedLynx.has(node.id));
		return joinedLynx.has(node.id) ? { ...fixed, x: snapToGrid(fixed.x ?? 0), y: snapToGrid(fixed.y ?? 0) } : fixed;
	});
	// A row whose parts changed size goes back together, each part seated on the one before.
	const changed = resized.filter((node, index) => {
		const before = settled[index] as OldNode;
		return node !== before && (node.x !== before.x || node.y !== before.y || sizeOf(node).width !== sizeOf(before).width || sizeOf(node).height !== sizeOf(before).height);
	});
	let lynx = resized;
	const reseated = new Set<string>();
	for (const id of [...changed.map((node) => node.id), ...joinedLynx]) {
		if (reseated.has(id)) continue;
		for (const member of chainOf(id)) reseated.add(member);
		const moves = reseatChain({ version: 1, nodes: lynx.map(asJointNode), wires: judgedWires as unknown as DiagramWire[] }, id);
		if (moves.size > 0) lynx = lynx.map((node) => ({ ...node, ...moves.get(node.id) }));
	}
	const moved = new Set(din.moved);
	lynx.forEach((node, index) => {
		const before = early[index] as OldNode;
		if (node.ports !== before.ports || (node !== settled[index] && (node.x !== settled[index]?.x || node.y !== settled[index]?.y))) moved.add(node.id);
		if (early[index] !== nodes[index] && (before.x !== nodes[index]?.x || before.y !== nodes[index]?.y)) moved.add(node.id);
	});
	return { nodes: lynx as T[], wires: judgedWires, moved };
}
