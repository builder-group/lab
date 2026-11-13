import { componentTables, type CatalogPort } from '@/modules/catalog';
import { placePorts, rerouteAround, toEngineNode } from '@/modules/engine';
import { COMB_PATTERNS, combArtwork, PANEL_ID, panelArtwork } from './panel';
import type { DiagramDoc, DiagramNode, DiagramWire } from './types';

/**
 * A distribution board with its cover on: the devices are a list on the node, and both the canvas and exports draw them from that list.
 */

export type BoardDeviceType = 'mcb' | 'rcbo' | 'rcd' | 'spd' | 'isolator';

export interface BoardDevice {
	id: string;
	type: BoardDeviceType;
	label: string;
	ratedCurrent?: string;
	tripCurve?: string;
	residualCurrent?: string;
	rcdType?: string;
	poles?: string;
	spdType?: string;
	/** An RCD feeding its own circuit straight out, rather than breakers. */
	ownWay?: boolean;
}

export const BOARD_COMPONENT_ID = 'consumer-unit';
export const MAX_BOARD_DEVICES = 12;
export const BOARD_DEVICE_TYPES: BoardDeviceType[] = ['mcb', 'rcbo', 'rcd', 'spd', 'isolator'];
export const TRIP_CURVES = ['B', 'C', 'D'];
export const RCD_TYPES = ['AC', 'A', 'F', 'B'];
export const DEVICE_POLES = ['Single', 'Double'];
export const SPD_TYPES = ['Type 1', 'Type 2', 'Type 1+2', 'Type 3'];
export const BOARD_DEVICE_LABELS: Record<BoardDeviceType, string> = { mcb: 'MCB', rcbo: 'RCBO', rcd: 'RCD', spd: 'SPD', isolator: 'Isolator' };

export const boardDevicesOf = (node: DiagramNode): BoardDevice[] => (node.data['consumerUnitDevices'] as BoardDevice[] | undefined) ?? [];
export const hasLiveBoardArt = (node: DiagramNode): boolean => node.componentId === BOARD_COMPONENT_ID || node.componentId === PANEL_ID || node.componentId in COMB_PATTERNS;

export function newBoardDevice(type: BoardDeviceType, id: string = crypto.randomUUID()): BoardDevice {
	return { id, type, ...(componentTables.deviceDefaults as Record<BoardDeviceType, Omit<BoardDevice, 'id' | 'type'>>)[type] };
}

const isBreaker = (device: BoardDevice): boolean => device.type === 'mcb' || device.type === 'rcbo';

/** A board takes one main switch. */
export const canAddDevice = (devices: BoardDevice[], type: BoardDeviceType): boolean =>
	devices.length < MAX_BOARD_DEVICES && (type !== 'isolator' || !devices.some((device) => device.type === 'isolator'));

export const feedsOwnWay = (device: BoardDevice, devices: BoardDevice[]): boolean =>
	device.type === 'rcd' && (device.ownWay ?? !devices.some(isBreaker));

function shareOut<T>(items: T[], groups: number): T[][] {
	const size = Math.ceil(items.length / Math.max(1, groups));
	return Array.from({ length: Math.max(1, groups) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

/** The order devices sit on the rail: main switch, surge protection, then each RCD with its breakers. */
export function railOrder(devices: BoardDevice[]): BoardDevice[] {
	const ofType = (...types: BoardDeviceType[]) => devices.filter((device) => types.includes(device.type));
	const residual = ofType('rcd');
	const feeding = residual.filter((device) => !feedsOwnWay(device, devices));
	const breakers = ofType('mcb', 'rcbo');
	const shares = shareOut(breakers, feeding.length);
	return [
		...ofType('isolator'),
		...ofType('spd'),
		...residual.filter((device) => feedsOwnWay(device, devices)),
		...(feeding.length > 0 ? feeding.flatMap((device, index) => [device, ...(shares[index] as BoardDevice[])]) : breakers)
	];
}

/** Devices that each give one outgoing way, in way order. */
export const wayDevices = (devices: BoardDevice[]): BoardDevice[] =>
	railOrder(devices).filter((device) => isBreaker(device) || feedsOwnWay(device, devices));

/** Which way number each device in the list feeds, or null for one that feeds none. */
export function wayNumbers(devices: BoardDevice[]): (number | null)[] {
	const ways = wayDevices(devices);
	return devices.map((device) => (ways.includes(device) ? ways.indexOf(device) + 1 : null));
}

// Geometry -------------------------------------------------------------------

const MODULE_DESIGN = { width: 100, height: 450 };
const MIN_SLOTS = 6;
const WINDOW_DESIGNS = {
	current: { margin: 26, pad: 4, slot: 40, height: 0.42, centre: 180 / 400, aspect: 180 / 40 },
	second: { margin: 26, pad: 4, slot: 50, height: 0.42, centre: 180 / 400, aspect: 180 / 50 },
	first: { margin: 22, pad: 4, slot: 43, height: 0.53, centre: 0.56, aspect: 180 / 50 }
};
const CURRENT_GEOMETRY = 3;
const FACE = { top: 100 / 450, height: 250 / 450 };

const moduleSlots = (device: BoardDevice): number => (device.type === 'mcb' && device.poles !== 'Double' ? 1 : 2);

function windowDesign(data: DiagramNode['data']) {
	const geometry = Number(data['dinGeometry']) || 0;
	if (geometry === 0) return WINDOW_DESIGNS.first;
	return geometry < CURRENT_GEOMETRY ? WINDOW_DESIGNS.second : WINDOW_DESIGNS.current;
}

const fittingSlots = (width: number, design: { margin: number; pad: number; slot: number }): number =>
	Math.max(1, Math.floor((width - (design.margin + design.pad) * 2) / design.slot + 1e-6));

/** The width a board wants so that its devices fit, keeping at least its current width. */
export function boardWidthFor(devices: BoardDevice[], width: number): number {
	const design = WINDOW_DESIGNS.current;
	const slots = Math.max(
		MIN_SLOTS,
		devices.reduce((sum, device) => sum + moduleSlots(device), 0)
	);
	return Math.max(width, (design.margin + design.pad) * 2 + slots * design.slot);
}

export interface BoardLayout {
	margin: number;
	pad: number;
	slots: number;
	way: number;
	moduleHeight: number;
	moduleY: number;
	windowY: number;
	windowWidth: number;
	windowHeight: number;
	modules: { device: BoardDevice; x: number; width: number }[];
	spare: number[];
}

/** Where a board's window and modules sit, in the node's own coordinates. */
export function boardLayout(node: Pick<DiagramNode, 'width' | 'height' | 'data'>): BoardLayout {
	const { width, height, data } = node;
	const design = windowDesign(data);
	const devices = (data['consumerUnitDevices'] as BoardDevice[] | undefined) ?? [];
	const slots = Math.max(
		fittingSlots(width, design),
		devices.reduce((sum, device) => sum + moduleSlots(device), 0)
	);
	const windowWidth = width - design.margin * 2;
	const byHeight = (height * design.height - design.pad * 2) / FACE.height / design.aspect;
	const bySlots = (windowWidth - design.pad * 2) / slots;
	const way = Math.max(3, Math.min(byHeight, bySlots));
	const moduleHeight = way * design.aspect;
	const windowHeight = moduleHeight * FACE.height + design.pad * 2;
	const windowY = height * design.centre - windowHeight / 2;
	let cursor = design.margin + design.pad;
	const modules = railOrder(devices).map((device) => {
		const moduleWidth = moduleSlots(device) * way;
		const placed = { device, x: cursor, width: moduleWidth };
		cursor += moduleWidth;
		return placed;
	});
	const used = devices.reduce((sum, device) => sum + moduleSlots(device), 0);
	return {
		margin: design.margin,
		pad: design.pad,
		slots,
		way,
		moduleHeight,
		moduleY: windowY + design.pad - moduleHeight * FACE.top,
		windowY,
		windowWidth,
		windowHeight,
		modules,
		spare: Array.from({ length: Math.max(0, slots - used) }, (_, index) => cursor + index * way)
	};
}

// Artwork --------------------------------------------------------------------

export type ArtPrimitive =
	| { kind: 'rect'; x: number; y: number; width: number; height: number; radius?: number; fill: string; opacity?: number }
	| { kind: 'circle'; cx: number; cy: number; r: number; fill?: string; stroke?: string; strokeWidth?: number }
	| { kind: 'lines'; points: [number, number][][]; stroke: string; strokeWidth: number };

const GREY = { 100: '#E8EAEC', 200: '#D3D6DA', 300: '#B4B9BF', 400: '#9298A0', 500: '#6E737A', 600: '#565A61', 700: '#43474D', 800: '#34373C' };
const MODULE = {
	rim: GREY[400],
	body: '#E8E8E8',
	bodyLight: '#F2F3F4',
	bodyShade: GREY[300],
	seam: GREY[300],
	cap: GREY[200],
	capLight: GREY[100],
	capShade: GREY[300],
	well: GREY[300],
	face: '#F5F5F5',
	faceShade: GREY[200],
	window: '#FFFFFF',
	screw: GREY[400],
	screwSlot: GREY[700],
	earth: '#FFD700',
	led: '#4CAF50',
	blue: '#2196F3',
	blueDark: '#1565C0',
	blueLight: '#64B5F6',
	test: '#FFD700',
	testDark: '#CC9900',
	red: '#E53935',
	redDark: '#B71C1C',
	redLight: '#EF5350',
	ink: GREY[600],
	mark: GREY[800]
};

const PITCH = MODULE_DESIGN.width;
const TALL = MODULE_DESIGN.height;
const MIDDLE = TALL / 2;
const SCREW_INSET = 46;
const SCREW_R = 12;
const FACE_HEIGHT = 250;
const FACE_TOP = (TALL - FACE_HEIGHT) / 2;
const CAP_HEIGHT = FACE_TOP - 16;
const CHEEK = 1;
const SIDE = 10;

type Placer = (primitive: ArtPrimitive) => void;

function moduleBody(add: Placer, modules: number, top: number[], bottom: number[], earth: number[] = []): void {
	const width = modules * PITCH;
	const clears = (fraction: number): boolean => {
		const x = fraction * width;
		const within = x - Math.floor(x / PITCH) * PITCH;
		return within >= SIDE + SCREW_R && within <= PITCH - SIDE - SCREW_R;
	};
	const caps = [...top, ...bottom].every(clears)
		? Array.from({ length: modules }, (_, index) => ({ x: index * PITCH + SIDE, w: PITCH - SIDE * 2 }))
		: [{ x: SIDE, w: width - SIDE * 2 }];
	add({ kind: 'rect', x: CHEEK, y: 0, width: width - CHEEK * 2, height: TALL, radius: 3, fill: MODULE.rim });
	add({ kind: 'rect', x: CHEEK + 4, y: 4, width: width - (CHEEK + 4) * 2, height: TALL - 8, radius: 1.6, fill: MODULE.body });
	add({ kind: 'rect', x: CHEEK + 4, y: 4, width: width - (CHEEK + 4) * 2, height: 4, fill: MODULE.bodyLight });
	add({ kind: 'rect', x: CHEEK + 4, y: TALL - 8, width: width - (CHEEK + 4) * 2, height: 4, fill: MODULE.bodyShade });
	for (let index = 1; index < modules; index++) add({ kind: 'rect', x: index * PITCH - 1, y: 10, width: 2, height: TALL - 20, fill: MODULE.seam });
	for (const cap of caps) {
		for (const y of [8, TALL - 8 - CAP_HEIGHT]) {
			add({ kind: 'rect', x: cap.x, y, width: cap.w, height: CAP_HEIGHT, radius: 1.9, fill: MODULE.cap });
			add({ kind: 'rect', x: cap.x, y, width: cap.w, height: 5, fill: MODULE.capLight });
			add({ kind: 'rect', x: cap.x, y: y + CAP_HEIGHT - 7, width: cap.w, height: 7, fill: MODULE.capShade });
		}
	}
	const earthHalf = SCREW_R + 4;
	for (const fraction of earth) {
		for (const y of [SCREW_INSET, TALL - SCREW_INSET]) {
			add({ kind: 'rect', x: fraction * width - earthHalf, y: y - earthHalf, width: earthHalf * 2, height: earthHalf * 2, radius: 1, fill: MODULE.earth });
		}
	}
	const screw = (cx: number, cy: number) => {
		add({ kind: 'circle', cx, cy, r: SCREW_R + 3, fill: MODULE.well });
		add({ kind: 'circle', cx, cy, r: SCREW_R, fill: MODULE.screw });
		add({ kind: 'lines', points: [[[cx - 6, cy], [cx + 6, cy]], [[cx, cy - 6], [cx, cy + 6]]], stroke: MODULE.screwSlot, strokeWidth: 2 });
	};
	for (const fraction of top) screw(fraction * width, SCREW_INSET);
	for (const fraction of bottom) screw(fraction * width, TALL - SCREW_INSET);
}

function moduleFace(add: Placer, x: number, width: number, options: { window?: boolean; led?: boolean } = {}): void {
	const { window = true, led = true } = options;
	add({ kind: 'rect', x: x + SIDE, y: FACE_TOP, width: width - SIDE * 2, height: FACE_HEIGHT, radius: 2, fill: MODULE.face });
	add({ kind: 'rect', x: x + SIDE, y: FACE_TOP, width: width - SIDE * 2, height: 4, fill: MODULE.faceShade });
	if (window) add({ kind: 'rect', x: x + 18, y: FACE_TOP + 12, width: Math.min(width - 36, 64), height: 24, radius: 0.6, fill: MODULE.window });
	if (led) add({ kind: 'rect', x: x + 18, y: FACE_TOP + FACE_HEIGHT - 36, width: 24, height: 14, fill: MODULE.led });
}

const SWITCH_THROW = 10;

function toggle(add: Placer, cx: number, isOff: boolean): void {
	const throwBy = isOff ? SWITCH_THROW : -SWITCH_THROW;
	add({ kind: 'rect', x: cx - 26, y: MIDDLE - 56, width: 52, height: 112, radius: 1.6, fill: MODULE.cap });
	add({ kind: 'rect', x: cx - 26, y: MIDDLE - 56, width: 52, height: 6, fill: MODULE.capShade });
	add({ kind: 'rect', x: cx - 20, y: MIDDLE - 42 + throwBy, width: 40, height: 84, radius: 1.1, fill: MODULE.blue });
	add({ kind: 'rect', x: cx - 20, y: MIDDLE + 30 + throwBy, width: 40, height: 12, fill: MODULE.blueDark });
	add({ kind: 'rect', x: cx - 14, y: MIDDLE - 36 + throwBy, width: 28, height: 10, fill: MODULE.blueLight, opacity: 0.6 });
}

function testButton(add: Placer, cx: number): void {
	add({ kind: 'rect', x: cx - 19, y: MIDDLE - 24, width: 38, height: 48, radius: 1.1, fill: MODULE.test });
	add({ kind: 'rect', x: cx - 19, y: MIDDLE + 14, width: 38, height: 10, fill: MODULE.testDark });
	add({ kind: 'lines', points: [[[cx - 8, MIDDLE - 10], [cx + 8, MIDDLE - 10]], [[cx, MIDDLE - 10], [cx, MIDDLE + 8]]], stroke: MODULE.mark, strokeWidth: 3 });
}

function drawModule(add: Placer, device: BoardDevice, isOff: boolean): number {
	const pair = [0.25, 0.75];
	switch (device.type) {
		case 'isolator': {
			moduleBody(add, 2, pair, pair);
			moduleFace(add, 0, 200, { window: false, led: false });
			add({ kind: 'rect', x: 40, y: MIDDLE - 56, width: 120, height: 112, radius: 1.6, fill: MODULE.cap });
			add({ kind: 'rect', x: 40, y: MIDDLE - 56, width: 120, height: 6, fill: MODULE.capShade });
			const throwBy = isOff ? SWITCH_THROW : -SWITCH_THROW;
			add({ kind: 'rect', x: 48, y: MIDDLE - 44 + throwBy, width: 104, height: 86, radius: 1.1, fill: MODULE.red });
			add({ kind: 'rect', x: 48, y: MIDDLE + 30 + throwBy, width: 104, height: 12, fill: MODULE.redDark });
			add({ kind: 'rect', x: 62, y: MIDDLE - 36 + throwBy, width: 76, height: 10, fill: MODULE.redLight, opacity: 0.6 });
			add({ kind: 'lines', points: [[[100, FACE_TOP + 16], [100, FACE_TOP + 40]]], stroke: MODULE.ink, strokeWidth: 6 });
			add({ kind: 'circle', cx: 100, cy: FACE_TOP + FACE_HEIGHT - 30, r: 9, stroke: MODULE.ink, strokeWidth: 5 });
			return 200;
		}
		case 'rcd':
		case 'rcbo':
			moduleBody(add, 2, pair, pair);
			moduleFace(add, 0, 200);
			toggle(add, 64, isOff);
			testButton(add, 146);
			return 200;
		case 'spd': {
			const third = [15 / 80, 40 / 80, 65 / 80];
			moduleBody(add, 2, third, third, [third[2] as number]);
			for (const x of [0, 100]) {
				moduleFace(add, x, 100, { window: false, led: false });
				add({ kind: 'rect', x: x + 22, y: FACE_TOP + 12, width: 56, height: FACE_HEIGHT - 24, radius: 2, fill: '#4CAF50' });
				add({ kind: 'rect', x: x + 22, y: FACE_TOP + FACE_HEIGHT - 24, width: 56, height: 12, fill: '#388E3C' });
				add({ kind: 'rect', x: x + 30, y: FACE_TOP + 24, width: 40, height: 34, radius: 0.9, fill: '#FFFFFF' });
				add({ kind: 'circle', cx: x + 50, cy: FACE_TOP + 41, r: 8, fill: '#81C784' });
				add({ kind: 'rect', x: x + 30, y: FACE_TOP + 72, width: 40, height: FACE_HEIGHT - 104, radius: 1.4, fill: '#66BB6A' });
			}
			return 200;
		}
		default:
			if (device.poles === 'Double') {
				moduleBody(add, 2, pair, pair);
				moduleFace(add, 0, 100);
				moduleFace(add, 100, 100);
				toggle(add, 50, isOff);
				toggle(add, 150, isOff);
				add({ kind: 'rect', x: 68, y: MIDDLE - 6 + (isOff ? SWITCH_THROW : -SWITCH_THROW), width: 64, height: 12, fill: MODULE.blue });
				return 200;
			}
			moduleBody(add, 1, [0.5], [0.5]);
			moduleFace(add, 0, 100);
			toggle(add, 50, isOff);
			return 100;
	}
}

function clip<Item extends ArtPrimitive>(item: Item, box: { x: number; y: number; width: number; height: number }): ArtPrimitive[] {
	if (item.kind !== 'rect') return item.kind === 'circle' && (item.cy + item.r < box.y || item.cy - item.r > box.y + box.height) ? [] : [item];
	const top = Math.max(item.y, box.y);
	const bottom = Math.min(item.y + item.height, box.y + box.height);
	if (bottom <= top) return [];
	return [{ ...item, y: top, height: bottom - top }];
}

/**
 * Everything drawn for a board, in the node's own coordinates: enclosure, label strip,
 * window and the live modules in it. Canvas and exports both draw this list.
 */
export function boardArtwork(node: Pick<DiagramNode, 'width' | 'height' | 'data'> & { componentId?: string }, deviceStates: Record<string, string> = {}): ArtPrimitive[] {
	if (node.componentId === PANEL_ID) return panelArtwork(node);
	if (node.componentId !== undefined && node.componentId in COMB_PATTERNS) return combArtwork(node);
	const { width, height } = node;
	const layout = boardLayout(node);
	const { margin, pad, windowY, windowWidth, windowHeight } = layout;
	const enclosure = GREY[400];
	const trim = GREY[200];
	const stripTop = windowY - 16;
	const trayTop = stripTop - 10;
	const trayBottom = windowY + windowHeight + 14;
	const seam = Math.max(trayBottom + 12, height * 0.64);
	const items: ArtPrimitive[] = [
		{ kind: 'rect', x: 0, y: 0, width, height, radius: 3, fill: enclosure },
		{ kind: 'rect', x: 2, y: 2, width: width - 4, height: height - 4, radius: 2, fill: '#EEF0F2' },
		{ kind: 'rect', x: 2, y: 2, width: width - 4, height: 12, radius: 2, fill: trim },
		{ kind: 'rect', x: 2, y: height - 10, width: width - 4, height: 8, fill: trim },
		{ kind: 'rect', x: margin - 10, y: trayTop, width: windowWidth + 20, height: trayBottom - trayTop, radius: 3, fill: '#E2E6EB' },
		{ kind: 'rect', x: margin - 10, y: trayTop, width: windowWidth + 20, height: 2, fill: trim }
	];
	if (seam < height - 24) items.push({ kind: 'rect', x: 2, y: seam, width: width - 4, height: 2, fill: trim });
	for (const [cx, cy] of [
		[12, 12],
		[width - 12, 12],
		[12, height - 12],
		[width - 12, height - 12]
	] as const) {
		items.push({ kind: 'circle', cx, cy, r: 4, fill: GREY[400] });
		items.push({ kind: 'rect', x: cx - 2.5, y: cy - 0.75, width: 5, height: 1.5, fill: GREY[600] });
	}
	items.push(
		{ kind: 'rect', x: margin, y: stripTop, width: windowWidth, height: 10, radius: 1, fill: GREY[200] },
		{ kind: 'rect', x: margin + 1, y: stripTop + 1, width: windowWidth - 2, height: 8, radius: 1, fill: '#FFFFFF' },
		{ kind: 'rect', x: margin - 2, y: windowY - 2, width: windowWidth + 4, height: windowHeight + 4, radius: 2, fill: enclosure },
		{ kind: 'rect', x: margin, y: windowY, width: windowWidth, height: windowHeight, radius: 1, fill: GREY[400] },
		{ kind: 'rect', x: margin, y: windowY, width: windowWidth, height: 3, fill: GREY[500] }
	);
	const windowBox = { x: margin, y: windowY, width: windowWidth, height: windowHeight };
	for (const placed of layout.modules) {
		const scaleY = layout.moduleHeight / TALL;
		const place: Placer = (primitive) => {
			let scaled: ArtPrimitive;
			const scaleX = placed.width / (moduleSlots(placed.device) * PITCH);
			if (primitive.kind === 'rect') {
				scaled = {
					...primitive,
					x: placed.x + primitive.x * scaleX,
					y: layout.moduleY + primitive.y * scaleY,
					width: primitive.width * scaleX,
					height: primitive.height * scaleY,
					...(primitive.radius ? { radius: primitive.radius * scaleX } : {})
				};
			} else if (primitive.kind === 'circle') {
				scaled = {
					...primitive,
					cx: placed.x + primitive.cx * scaleX,
					cy: layout.moduleY + primitive.cy * scaleY,
					r: primitive.r * Math.min(scaleX, scaleY),
					...(primitive.strokeWidth ? { strokeWidth: primitive.strokeWidth * scaleX } : {})
				};
			} else {
				scaled = {
					...primitive,
					points: primitive.points.map((line) => line.map(([x, y]): [number, number] => [placed.x + x * scaleX, layout.moduleY + y * scaleY])),
					strokeWidth: primitive.strokeWidth * scaleX
				};
			}
			items.push(...clip(scaled, windowBox));
		};
		drawModule(place, placed.device, deviceStates[placed.device.id] === 'off');
	}
	for (const x of layout.spare) {
		items.push({ kind: 'rect', x: x + 1, y: windowY + pad, width: layout.way - 2, height: windowHeight - pad * 2, radius: 1, fill: '#E6EAEF' });
	}
	return items;
}

// Editing --------------------------------------------------------------------

const WAY_PORT_TYPES = ['L', 'N', 'PE'];
const PORT_SPACING = 25;
export const GROUND_OFFSET = 0.85;

function waysOf(ports: CatalogPort[]): CatalogPort[][] {
	const ways = new Map<number, CatalogPort[]>();
	for (const port of ports) {
		if (port.role !== 'out') continue;
		const ordinal = port.ordinal ?? 1;
		ways.set(ordinal, [...(ways.get(ordinal) ?? []), port]);
	}
	return [...ways.entries()].sort((a, b) => a[0] - b[0]).map(([, group]) => group);
}

/** The width a block wants for its devices, with at least `minSlots` module spaces. */
export function blockWidth(devices: BoardDevice[], data: DiagramNode['data'], minSlots: number = MIN_SLOTS): number {
	const design = windowDesign(data);
	const slots = Math.max(
		minSlots,
		devices.reduce((sum, device) => sum + moduleSlots(device), 0)
	);
	return (design.margin + design.pad) * 2 + slots * design.slot;
}

function designHeight(data: DiagramNode['data']): number {
	const geometry = Number(data['dinGeometry']) || 0;
	return geometry === 0 ? 180.83333333333334 : 400;
}

export function blockHeight(ports: Pick<CatalogPort, 'side'>[], data: DiagramNode['data']): number {
	const tallestSide = Math.max(...(['left', 'right'] as const).map((side) => ports.filter((port) => port.side === side).length));
	return Math.max(designHeight(data), (tallestSide + 1) * PORT_SPACING);
}

/** Which side each way's terminals go: along the bottom while they fit, then up the sides. */
export function waySides(ways: { length: number }[], width: number): CatalogPort['side'][] {
	const perSide = Math.floor(width / PORT_SPACING) - 1;
	let onBottom = 0;
	for (let used = 0; onBottom < ways.length && (onBottom === 0 || used + (ways[onBottom] as { length: number }).length <= perSide); onBottom++) {
		used += (ways[onBottom] as { length: number }).length;
	}
	const onLeft = Math.ceil((ways.length - onBottom) / 2);
	return ways.map((_, way) => (way < onBottom ? 'bottom' : way < onBottom + onLeft ? 'left' : 'right'));
}

type LoosePort = Omit<CatalogPort, 'offset'> & { offset?: number };

/** Spreads ports along each side as the engine does, keeping any that have a set position. */
export function placeBoardPorts(node: Pick<DiagramNode, 'id' | 'width' | 'height' | 'x' | 'y' | 'type' | 'componentId' | 'label' | 'data' | 'ports'>, ports: LoosePort[]): CatalogPort[] {
	const counts = new Map<string, number>();
	const engineNode = toEngineNode({ ...(node as DiagramNode), ports: [] });
	const placed = new Map(
		placePorts({
			...engineNode,
			ports: ports.map((port) => {
				const index = counts.get(port.side) ?? 0;
				counts.set(port.side, index + 1);
				return { id: port.id, type: port.type, ...(port.role ? { role: port.role } : {}), placement: { side: port.side, ...(port.offset !== undefined ? { offset: port.offset } : {}) }, index };
			})
		}).map((port) => [port.id, port])
	);
	return ports.map((port) => {
		const position = placed.get(port.id);
		const along = port.side === 'top' || port.side === 'bottom' ? (position?.x ?? 0) / node.width : (position?.y ?? 0) / node.height;
		return { ...port, offset: port.offset ?? along };
	});
}

const withoutOffset = ({ offset: _offset, ...port }: CatalogPort): LoosePort => port;

/**
 * A board's ports with these devices, as one block: supply on top, a set of terminals
 * per way, and wires on a way with no device left removed. `ownWay` turns on when an RCD's way
 * already has cables.
 */
export function boardBlock(node: DiagramNode, devices: BoardDevice[], wires: DiagramWire[]): { block: DiagramNode; wires: DiagramWire[] } {
	const isWired = (ports: CatalogPort[]): boolean =>
		ports.some((port) => wires.some((wire) => (wire.sourceNodeId === node.id && wire.sourcePortId === port.id) || (wire.targetNodeId === node.id && wire.targetPortId === port.id)));
	const before = boardDevicesOf(node);
	const beforeWays = wayDevices(before);
	const existing = waysOf(node.ports);
	const byDevice = new Map(beforeWays.map((device, index) => [device.id, existing[index]]));
	const leftover = existing.slice(beforeWays.length);
	const kept = devices.map((device) => {
		const way = byDevice.get(device.id);
		return device.ownWay === undefined && !feedsOwnWay(device, devices) && way && !isBreaker(device) && isWired(way) ? { ...device, ownWay: true } : device;
	});
	const newWay = (): CatalogPort[] => WAY_PORT_TYPES.map((type) => ({ id: crypto.randomUUID(), type, side: 'bottom', offset: 0.5, role: 'out' }));
	const ways = [
		...wayDevices(kept).map((device, index) => (byDevice.get(device.id) ?? leftover.shift() ?? newWay()).map((port) => ({ ...port, marking: wayMarking(device, index, port.type) }))),
		...leftover.filter(isWired).map((group) => group.map(({ marking: _marking, ...port }) => port))
	];
	const design = windowDesign(node.data);
	const minSlots = Math.min(MIN_SLOTS, fittingSlots(node.width, design));
	const fresh = blockWidth(kept, node.data, minSlots);
	const width = Math.abs(node.width - blockWidth(before, node.data, minSlots)) < 1 ? fresh : Math.max(node.width, fresh);
	const sides = waySides(ways, width);
	const others = node.ports.filter((port) => port.role !== 'in' && port.role !== 'out');
	const earth = others.some((port) => (port.type === 'GND' || port.type === 'PE') && port.role !== 'in' && port.role !== 'out')
		? []
		: [{ id: crypto.randomUUID(), type: 'GND', side: 'top' as const, offset: GROUND_OFFSET }];
	const loose: LoosePort[] = [
		...node.ports.filter((port) => port.role === 'in').map((port) => ({ ...withoutOffset(port), side: 'top' as const })),
		...ways.flatMap((group, way) => group.map((port) => ({ ...withoutOffset(port), side: sides[way] as CatalogPort['side'], role: 'out' as const, ordinal: way + 1 }))),
		...others,
		...earth
	];
	const previous = blockHeight(node.ports, node.data);
	const wanted = blockHeight(loose, node.data);
	const height = Math.abs(node.height - previous) < 1 ? wanted : Math.max(node.height, wanted);
	const sized: DiagramNode = { ...node, width, height, data: { ...node.data, consumerUnitDevices: kept } };
	const ports = placeBoardPorts(sized, loose);
	const portIds = new Set(ports.map((port) => port.id));
	const lost = (nodeId: string, portId: string): boolean => nodeId === node.id && !portIds.has(portId);
	return {
		block: { ...sized, ports },
		wires: wires.filter((wire) => !lost(wire.sourceNodeId, wire.sourcePortId) && !lost(wire.targetNodeId, wire.targetPortId))
	};
}

/** Sets a board's devices. Each way keeps its terminals. */
export function setBoardDevices(doc: DiagramDoc, nodeId: string, devices: BoardDevice[]): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return doc;
	const { block, wires } = boardBlock(node, devices, doc.wires);
	return rerouteAround({ ...doc, wires, nodes: doc.nodes.map((candidate) => (candidate.id === nodeId ? block : candidate)) }, [nodeId]);
}

export function wayMarking(device: BoardDevice, index: number, type: string): string {
	return `${device.label.trim() || `Circuit ${index + 1}`} ${type}`;
}

/** The devices a board without a list gets: one for each way it was wired with. */
export function legacyBoardDevices(node: DiagramNode, wires: DiagramWire[], nodes: DiagramNode[]): BoardDevice[] {
	const defaults = componentTables.deviceDefaults as Record<BoardDeviceType, Omit<BoardDevice, 'id' | 'type'>>;
	const ways = [...new Set(node.ports.filter((port) => port.role === 'out').map((port) => port.ordinal ?? 1))].sort((a, b) => a - b);
	const labelOf = (way: number): string => {
		const line = node.ports.find((port) => port.role === 'out' && (port.ordinal ?? 1) === way && port.type === 'L');
		const wire = line && wires.find((candidate) => (candidate.sourceNodeId === node.id && candidate.sourcePortId === line.id) || (candidate.targetNodeId === node.id && candidate.targetPortId === line.id));
		const other = wire && (wire.sourceNodeId === node.id ? wire.targetNodeId : wire.sourceNodeId);
		return (other && nodes.find((candidate) => candidate.id === other)?.label) || '';
	};
	const figure = (key: string): number | undefined => {
		const value = Number(node.data[key]);
		return Number.isFinite(value) && value > 0 ? value : undefined;
	};
	const main = figure('main-switch');
	const residual = figure('rcd');
	return [
		{ ...defaults.isolator, id: `${node.id}:main`, type: 'isolator', label: '', ...(main ? { ratedCurrent: `${main} A` } : {}) },
		{ ...defaults.rcd, id: `${node.id}:rcd`, type: 'rcd', label: '', ...(residual ? { residualCurrent: `${residual} mA` } : {}) },
		...ways.map((way): BoardDevice => ({ ...defaults.mcb, id: `${node.id}:way-${way}`, type: 'mcb', label: labelOf(way) }))
	];
}
