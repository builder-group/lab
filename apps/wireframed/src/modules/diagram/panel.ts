import type { CatalogPort } from '@/modules/catalog';
import { resolvePortColour } from '@/modules/settings/store';
import type { ArtPrimitive } from './board';
import railInsets from './rail-insets.json';
import type { DiagramNode, DiagramWire } from './types';

const RAIL_INSETS = railInsets as Record<string, { left: number; right: number; top: number; bottom: number; height: number }>;

/**
 * A distribution board with its cover off, and the comb busbars on its rail. Both change with their
 * width, so they're drawn from their size rather than by stretching a picture.
 */

export const PANEL_ID = 'distribution-panel';
export const SLOT_PITCH = 40;
export const COMB_HEIGHT = 30;
/** How far above a module's top a comb starts, so its pins land on the module's terminals. */
export const COMB_REACH = COMB_HEIGHT - 5;
export const COMB_PATTERNS: Record<string, string[]> = {
	'din-comb-1p': ['L'],
	'din-comb-2p': ['L', 'N'],
	'din-comb-3p': ['L1', 'L2', 'L3'],
	'din-comb-4p': ['L1', 'L2', 'L3', 'N']
};

export type BarPosition = 'bottom' | 'top' | 'none';

const BAY = 190;
const RAIL_INSET = 30;
const BAR_LAYOUTS: Record<BarPosition, { top: number; bottom: number; bars: number | null }> = {
	bottom: { top: 85, bottom: 125, bars: 380 },
	top: { top: 125, bottom: 85, bars: 20 },
	none: { top: 105, bottom: 105, bars: null }
};
const BAR_GAP = 30;
const TERMINAL_INSET = 15;
const TERMINAL_PITCH = 25;

export function barPosition(data: DiagramNode['data']): BarPosition {
	const position = data['barPosition'];
	return position === 'top' || position === 'none' ? position : 'bottom';
}

export const rowHeight = (position: BarPosition): number => BAR_LAYOUTS[position].top + BAY + BAR_LAYOUTS[position].bottom;

const terminalsFit = (start: number, end: number): number => Math.max(1, Math.floor((end - start - 2 * TERMINAL_INSET) / TERMINAL_PITCH) + 1);

function terminalsAlong(start: number, end: number, count: number = terminalsFit(start, end)): number[] {
	const from = start + TERMINAL_INSET;
	const to = end - TERMINAL_INSET;
	if (count <= 1) return [Math.round((from + to) / 2 / 5) * 5];
	return Array.from({ length: count }, (_, index) => Math.round((from + ((to - from) * index) / (count - 1)) / 5) * 5);
}

function panelBars(width: number) {
	const left = RAIL_INSET;
	const right = Math.max(left, width - RAIL_INSET);
	const each = Math.max(0, (right - left - BAR_GAP) / 2);
	const neutral = { start: left, end: left + each };
	const earth = { start: right - each, end: right };
	return { neutral: { ...neutral, terminals: terminalsAlong(neutral.start, neutral.end) }, earth: { ...earth, terminals: terminalsAlong(earth.start, earth.end) } };
}

const barRows = (height: number, position: BarPosition): number[] => {
	const bars = BAR_LAYOUTS[position].bars;
	if (bars === null) return [];
	const row = rowHeight(position);
	return Array.from({ length: Math.max(1, Math.round(height / row)) }, (_, index) => index * row + bars);
};

const facing = (position: BarPosition): CatalogPort['side'] => (position === 'top' ? 'bottom' : 'top');

function terminal(type: string, x: number, y: number, width: number, side: CatalogPort['side'], extra: Partial<CatalogPort> = {}): CatalogPort {
	return { id: crypto.randomUUID(), type, side, offset: x / width, local: { x, y }, ...extra };
}

/** The neutral and earth bars' terminals on a board this size. */
export function panelTerminals(width: number, height: number, data: DiagramNode['data'] = {}, extra: Partial<CatalogPort> = {}): CatalogPort[] {
	const position = barPosition(data);
	const bars = panelBars(width);
	const rows = barRows(height, position);
	const along = (type: string, xs: number[]) => rows.flatMap((y) => xs.map((x) => terminal(type, x, y, width, facing(position), extra)));
	return [...along('N', bars.neutral.terminals), ...along('PE', bars.earth.terminals)];
}

/** Keeps a board's bar terminals on its bars after a resize. A terminal with a wire on it stays. */
export function syncPanelTerminals(node: DiagramNode, wires: DiagramWire[]): DiagramNode {
	if (node.componentId !== PANEL_ID || !node.ports.some((port) => port.local)) return node;
	const position = barPosition(node.data);
	const rows = barRows(node.height, position);
	const isBarPort = (port: CatalogPort): boolean => !!port.local && (port.type === 'N' || port.type === 'PE');
	const wired = new Set<string>();
	for (const wire of wires) {
		if (wire.sourceNodeId === node.id) wired.add(wire.sourcePortId);
		if (wire.targetNodeId === node.id) wired.add(wire.targetPortId);
	}
	const bars = panelBars(node.width);
	const side = facing(position);
	if (rows.length === 0) {
		const kept = node.ports.filter((port) => !isBarPort(port) || wired.has(port.id));
		return kept.length === node.ports.length ? node : { ...node, ports: kept };
	}
	const row = rowHeight(position);
	const rowOf = (port: CatalogPort): number => Math.max(0, Math.min(rows.length - 1, Math.floor((port.local as { y: number }).y / row)));
	let changed = false;
	const along = (type: string, bar: { start: number; end: number; terminals: number[] }): CatalogPort[] => {
		const ours = node.ports.filter((port) => port.type === type && port.local);
		const placed: CatalogPort[] = [];
		rows.forEach((y, rowIndex) => {
			const onRow = ours.filter((port) => rowOf(port) === rowIndex).sort((a, b) => (a.local as { x: number }).x - (b.local as { x: number }).x);
			const wanted = bar.terminals.length;
			const kept = [...onRow];
			for (let index = kept.length - 1; index >= 0 && kept.length > wanted; index--) {
				if (!wired.has((kept[index] as CatalogPort).id)) kept.splice(index, 1);
			}
			while (kept.length < wanted) kept.push(terminal(type, 0, y, node.width, side));
			if (kept.length !== onRow.length) changed = true;
			const xs = kept.length === wanted ? bar.terminals : terminalsAlong(bar.start, bar.end, kept.length);
			kept.forEach((port, index) => {
				const x = xs[index] as number;
				if (port.local?.x !== x || port.local.y !== y || port.side !== side) changed = true;
				placed.push({ ...port, side, offset: x / node.width, local: { x, y } });
			});
		});
		const stays = new Set(placed.map((port) => port.id));
		if (ours.some((port) => !stays.has(port.id))) changed = true;
		return placed;
	};
	const neutral = along('N', bars.neutral);
	const earth = along('PE', bars.earth);
	return changed ? { ...node, ports: [...node.ports.filter((port) => !isBarPort(port)), ...neutral, ...earth] } : node;
}

const OLD_OPEN_BOARD_ID = 'din-rail-enclosure';

/**
 * Early on, taking a board's cover off left a plain DIN enclosure, which has no cover to put back.
 * Those are told from one placed on purpose by the modules a device list fitted to them, and become
 * a proper open board, with the same wires and modules on its rail.
 */
export function migrateOldOpenBoards(nodes: DiagramNode[]): DiagramNode[] {
	const oldBoards = new Map<string, DiagramNode>();
	for (const node of nodes) {
		if (node.componentId !== OLD_OPEN_BOARD_ID) continue;
		const wasFitted = nodes.some((other) => other.data['attachedToId'] === node.id && other.data['boardDevice'] !== undefined);
		if (wasFitted) oldBoards.set(node.id, node);
	}
	if (oldBoards.size === 0) return nodes;
	return nodes.map((node) => {
		const board = oldBoards.get(node.id);
		if (board) {
			const row = rowHeight('bottom');
			const height = Math.max(1, Math.round(board.height / row)) * row;
			const hasBars = board.ports.some((port) => port.local && (port.type === 'N' || port.type === 'PE'));
			const ports = hasBars ? board.ports : [...board.ports, ...panelTerminals(board.width, height, board.data)];
			return { ...board, componentId: PANEL_ID, height, ports };
		}
		const host = oldBoards.get(String(node.data['attachedToId'] ?? ''));
		if (!host) return node;
		const row = rowHeight('bottom');
		const open = { ...host, componentId: PANEL_ID, height: Math.max(1, Math.round(host.height / row)) * row };
		const rails = railsOf(open);
		const middle = node.y + node.height / 2;
		const nearest = rails.reduce((best, candidate) => (Math.abs(candidate.centreY - middle) < Math.abs(best.centreY - middle) ? candidate : best), rails[0] as Rail);
		return { ...node, y: nearest.centreY - node.height / 2 };
	});
}

export interface Rail {
	x: number;
	y: number;
	width: number;
	height: number;
	centreY: number;
}

/** The strips of a board or rail that modules clip onto, top to bottom. */
export function railsOf(node: Pick<DiagramNode, 'x' | 'y' | 'width' | 'height' | 'componentId' | 'data'>): Rail[] {
	if (node.componentId !== PANEL_ID) {
		const insets = RAIL_INSETS[node.componentId];
		if (!insets) return [{ x: node.x, y: node.y, width: node.width, height: node.height, centreY: node.y + node.height / 2 }];
		const height = Math.max(0, insets.height - insets.top - insets.bottom);
		return Array.from({ length: Math.max(1, Math.round(node.height / insets.height)) }, (_, index) => {
			const y = node.y + index * insets.height + insets.top;
			return { x: node.x + insets.left, y, width: Math.max(0, node.width - insets.left - insets.right), height, centreY: y + height / 2 };
		});
	}
	const position = barPosition(node.data);
	const { top, bottom } = BAR_LAYOUTS[position];
	const row = rowHeight(position);
	const height = Math.max(0, row - top - bottom);
	return Array.from({ length: Math.max(1, Math.round(node.height / row)) }, (_, index) => {
		const y = node.y + index * row + top;
		return { x: node.x + RAIL_INSET, y, width: Math.max(0, node.width - RAIL_INSET * 2), height, centreY: y + height / 2 };
	});
}

const GREY = { 100: '#E8EAEC', 200: '#D3D6DA', 300: '#B4B9BF', 400: '#9298A0', 500: '#6E737A', 600: '#565A61' };
const PANEL = { edge: GREY[400], inside: '#EEF0F2', band: GREY[200], tray: '#E4E8ED', rail: GREY[300], railTop: GREY[400], channel: GREY[200], lip: GREY[100], lipShade: GREY[400], slot: GREY[600], neutral: '#3B7CD1', neutralShade: '#2A5FA6', earth: '#3F9142', earthStripe: '#E7D14B' };
const HEADER = 22;
const CHANNEL_HEIGHT = 60;
const LIP = 9;
const BAR_HALF = 13;

export function panelArtwork(node: Pick<DiagramNode, 'width' | 'height' | 'data'>): ArtPrimitive[] {
	const { width, height, data } = node;
	const { top, bottom, bars } = BAR_LAYOUTS[barPosition(data)];
	const row = top + BAY + bottom;
	const rows = Math.max(1, Math.round(height / row));
	const left = RAIL_INSET;
	const right = width - RAIL_INSET;
	const slots = Math.max(1, Math.floor(Math.max(width - RAIL_INSET * 2, SLOT_PITCH) / SLOT_PITCH));
	const bar = panelBars(width);
	const items: ArtPrimitive[] = [
		{ kind: 'rect', x: 0, y: 0, width, height, radius: 3, fill: PANEL.edge },
		{ kind: 'rect', x: 3, y: 3, width: width - 6, height: height - 6, radius: 2, fill: PANEL.inside },
		{ kind: 'rect', x: 3, y: 3, width: width - 6, height: HEADER - 3, radius: 2, fill: PANEL.band },
		{ kind: 'rect', x: 3, y: height - 11, width: width - 6, height: 8, fill: PANEL.band }
	];
	for (let index = 0; index < rows; index++) {
		const start = index * row;
		const railTop = start + top;
		const railBottom = railTop + BAY;
		const channelTop = (railTop + railBottom) / 2 - CHANNEL_HEIGHT / 2;
		const channelBottom = channelTop + CHANNEL_HEIGHT;
		const barY = start + (bars ?? 0);
		const barsAbove = bars !== null && bars < top;
		const barsBelow = bars !== null && !barsAbove;
		const upperFrom = barsAbove ? start + (bars as number) + BAR_HALF + 6 : index === 0 ? HEADER + 8 : start + 6;
		const lowerTo = barsBelow ? start + (bars as number) - BAR_HALF - 6 : start + row - (index === rows - 1 ? 18 : 6);
		items.push(
			{ kind: 'rect', x: 12, y: upperFrom, width: width - 24, height: railTop - 6 - upperFrom, radius: 2, fill: PANEL.tray },
			{ kind: 'rect', x: 12, y: railBottom, width: width - 24, height: lowerTo - railBottom, radius: 2, fill: PANEL.tray },
			{ kind: 'rect', x: left, y: railTop, width: right - left, height: BAY, radius: 2, fill: PANEL.rail },
			{ kind: 'rect', x: left, y: railTop, width: right - left, height: 5, fill: PANEL.railTop },
			{ kind: 'rect', x: left, y: channelTop, width: right - left, height: CHANNEL_HEIGHT, fill: PANEL.channel },
			{ kind: 'rect', x: left, y: channelTop, width: right - left, height: LIP, fill: PANEL.lip },
			{ kind: 'rect', x: left, y: channelBottom - LIP, width: right - left, height: LIP, fill: PANEL.lipShade }
		);
		for (let slot = 1; slot < slots; slot++) {
			const x = left + slot * SLOT_PITCH;
			items.push({
				kind: 'lines',
				points: [
					[
						[x, channelTop + LIP],
						[x, channelBottom - LIP]
					]
				],
				stroke: PANEL.lipShade,
				strokeWidth: 0.75
			});
		}
		for (let slot = 0; slot < slots; slot++) {
			items.push({ kind: 'rect', x: left + (slot + 0.5) * SLOT_PITCH - 3, y: (channelTop + channelBottom) / 2 - 9, width: 6, height: 18, fill: PANEL.slot });
		}
		if (bars !== null) {
			const neutralWidth = bar.neutral.end - bar.neutral.start;
			const earthWidth = bar.earth.end - bar.earth.start;
			items.push(
				{ kind: 'rect', x: bar.neutral.start, y: barY - BAR_HALF, width: neutralWidth, height: BAR_HALF * 2, radius: 2, fill: PANEL.neutral },
				{ kind: 'rect', x: bar.neutral.start, y: barY + BAR_HALF * 0.4, width: neutralWidth, height: BAR_HALF * 0.6, fill: PANEL.neutralShade },
				{ kind: 'rect', x: bar.earth.start, y: barY - BAR_HALF, width: earthWidth, height: BAR_HALF * 2, radius: 2, fill: PANEL.earth },
				{ kind: 'rect', x: bar.earth.start, y: barY - BAR_HALF, width: earthWidth, height: BAR_HALF, fill: PANEL.earthStripe }
			);
		}
	}
	return items;
}

export function combArtwork(node: Pick<DiagramNode, 'width' | 'height' | 'data'> & { componentId?: string }): ArtPrimitive[] {
	const { width, height, data } = node;
	const ways = Math.max(1, Math.round(width / SLOT_PITCH));
	const pitch = width / ways;
	const bodyHeight = height * 0.56;
	const poles = COMB_PATTERNS[node.componentId ?? ''] ?? ['L'];
	const phase = Number(data['combPhase'] ?? 0) || 0;
	const band = (bodyHeight - 4) / poles.length;
	const centre = (pole: number): number => 2 + band * (pole + 0.5);
	const thickness = Math.min(3, band * 0.6);
	const items: ArtPrimitive[] = [
		{ kind: 'rect', x: 0, y: 0, width, height: bodyHeight + 2, radius: 1.5, fill: GREY[400] },
		{ kind: 'rect', x: 1, y: 1, width: width - 2, height: bodyHeight, radius: 1, fill: GREY[200] },
		...poles.map((type, pole): ArtPrimitive => ({ kind: 'rect', x: 4, y: centre(pole) - thickness / 2, width: width - 8, height: thickness, fill: resolvePortColour(type) }))
	];
	for (let way = 0; way < ways; way++) {
		const pole = (phase + way) % poles.length;
		const x = pitch * way + pitch / 2;
		const y = centre(pole) - thickness / 2;
		items.push(
			{ kind: 'rect', x: x - 4, y: bodyHeight + 2, width: 8, height: height - bodyHeight - 2, fill: GREY[500] },
			{ kind: 'rect', x: x - 3, y, width: 6, height: height - y - 1, fill: resolvePortColour(poles[pole] as string) }
		);
	}
	return items;
}
