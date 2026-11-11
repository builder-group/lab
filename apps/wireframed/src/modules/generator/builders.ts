import type { CatalogPort, PaletteEntry, PortSide } from '@/modules/catalog';
import { createNode, snapToGrid, withModel } from '@/modules/diagram/operations';
import { nodeBounds } from '@/modules/diagram/geometry';
import type { DiagramDoc, DiagramNode, DiagramWire, Point, Rect } from '@/modules/diagram/types';
import { placePorts, routeAmong, tidyCorridors, toEngineNode, vehicleBatteryIds } from '@/modules/engine';
import type { PartsCatalog } from './materialise';

export type ParallelMode = 'busbar' | 'daisy-chain';
export type CombineMode = 'mc4' | 'combiner-box' | 'busbar' | 'none';
export type BuilderOrientation = 'vertical' | 'horizontal';

export const BANK_MIN = 2;
export const BANK_MAX = 24;
export const ARRAY_MIN = 2;
export const ARRAY_MAX = 48;
/** From three strings up, NEC 690.9 requires each to be fused. */
export const FUSED_STRINGS_FROM = 3;
const COMBINER_BOX_WAYS = 4;
const MC4_BY_STRINGS: Record<number, string> = { 2: 'mc4-connector-2to1', 3: 'mc4-connector', 4: 'mc4-connector-4to1' };

const BASE_GAP = 40;
const SIDE_ROOM = 40;
const BANK_BUSBAR_GAP = 120;
const ARRAY_COMBINER_GAP = 70;
const FUSED_COMBINER_GAP = 200;
const FUSE_CLEARANCE = 40;
const FUSE_SCALE = 0.4;
const FUSE_MIN_LENGTH = 50;
const BANK_BUSBAR_RATING = 300;
const ARRAY_BUSBAR_RATING = 100;

export interface PortRef {
	nodeId: string;
	portId: string;
}

interface Takeoff {
	pos: PortRef;
	neg: PortRef;
}

export interface BuiltGroup {
	nodes: DiagramNode[];
	wires: DiagramWire[];
	takeoff: Takeoff | null;
	bounds: Rect;
}

export interface BuiltBank extends BuiltGroup {
	batteryNodeIds: string[];
	hasBusbars: boolean;
}

export interface BuiltArray extends BuiltGroup {
	panelNodeIds: string[];
	combinerKind: Exclude<CombineMode, 'none'> | null;
	fuseNodeIds: string[];
}

export interface GroupOptions {
	/** The part as listed, which also covers saved parts. */
	entry: PaletteEntry;
	modelId?: string | undefined;
	count: number;
	series: number;
	rows: number;
	cols: number;
	seriesDirection?: 'rows' | 'columns';
	orientation?: BuilderOrientation;
	anchor: Point;
	anchorMode?: 'top-left' | 'center';
}

export interface BankOptions extends GroupOptions {
	parallelMode: ParallelMode;
}

export interface ArrayOptions extends GroupOptions {
	combineMode: CombineMode;
	fuseStrings?: boolean;
}

export type BuildResult<T> = T | { error: string };

export const isBuildError = <T extends object>(result: BuildResult<T>): result is { error: string } => 'error' in result;

interface StringPlan {
	parallel: number;
	seriesLinks: { from: number; to: number }[];
	parallelLinks: { from: number; to: number; polarity: 'pos' | 'neg' }[];
	strings: { index: number; pos: number; neg: number }[];
	needsCombiner: boolean;
}

/** Units are numbered string by string, and each string runs negative to positive. */
function planStrings(count: number, series: number, combines: boolean): StringPlan {
	const parallel = count / series;
	const seriesLinks: StringPlan['seriesLinks'] = [];
	const strings: StringPlan['strings'] = [];
	for (let index = 0; index < parallel; index++) {
		const start = index * series;
		for (let unit = 0; unit < series - 1; unit++) seriesLinks.push({ from: start + unit, to: start + unit + 1 });
		strings.push({ index, pos: start + series - 1, neg: start });
	}
	const needsCombiner = combines && parallel > 1;
	const parallelLinks: StringPlan['parallelLinks'] = [];
	if (!needsCombiner) {
		for (let index = 0; index < parallel - 1; index++) {
			const here = strings[index] as StringPlan['strings'][number];
			const next = strings[index + 1] as StringPlan['strings'][number];
			parallelLinks.push({ from: here.pos, to: next.pos, polarity: 'pos' }, { from: here.neg, to: next.neg, polarity: 'neg' });
		}
	}
	return { parallel, seriesLinks, parallelLinks, strings, needsCombiner };
}

function gaps(sides: PortSide[]): { gapX: number; gapY: number } {
	const unique = new Set(sides);
	const horizontal = unique.has('left') || unique.has('right');
	const vertical = unique.has('top') || unique.has('bottom');
	if (unique.size === 1) return { gapX: BASE_GAP + SIDE_ROOM, gapY: BASE_GAP + SIDE_ROOM };
	return { gapX: BASE_GAP + (horizontal ? SIDE_ROOM : 0), gapY: BASE_GAP + (vertical ? SIDE_ROOM : 0) };
}

interface GridLayout {
	positions: Point[];
	bounds: Rect;
}

function layOutGrid(options: { count: number; rows: number; cols: number; width: number; height: number; gapX: number; gapY: number; x: number; y: number; order: 'rows' | 'columns' }): GridLayout {
	const { count, rows, cols, width, height, gapX, gapY, x, y, order } = options;
	const pitchX = snapToGrid(width + gapX);
	const pitchY = snapToGrid(height + gapY);
	const positions = Array.from({ length: Math.max(0, Math.min(count, rows * cols)) }, (_, index) => {
		const row = order === 'columns' ? index % rows : Math.floor(index / cols);
		const col = order === 'columns' ? Math.floor(index / rows) : index % cols;
		return { x: snapToGrid(x + col * pitchX), y: snapToGrid(y + row * pitchY) };
	});
	if (positions.length === 0) return { positions, bounds: { x: snapToGrid(x), y: snapToGrid(y), width: 0, height: 0 } };
	const left = Math.min(...positions.map((point) => point.x));
	const top = Math.min(...positions.map((point) => point.y));
	const right = Math.max(...positions.map((point) => point.x + width));
	const bottom = Math.max(...positions.map((point) => point.y + height));
	return { positions, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
}

function makeWire(from: PortRef, to: PortRef): DiagramWire {
	return {
		id: crypto.randomUUID(),
		sourceNodeId: from.nodeId,
		sourcePortId: from.portId,
		targetNodeId: to.nodeId,
		targetPortId: to.portId,
		midpoints: [],
		routingMode: 'auto'
	};
}

const refOf = (node: DiagramNode, port: CatalogPort): PortRef => ({ nodeId: node.id, portId: port.id });

function terminalPair(node: DiagramNode, posType: string, negType: string): { pos: CatalogPort; neg: CatalogPort } | null {
	const pos = node.ports.find((port) => port.type === posType);
	const neg = node.ports.find((port) => port.type === negType);
	return pos && neg ? { pos, neg } : null;
}

function makeUnit(entry: PaletteEntry, modelId: string | undefined, catalog: PartsCatalog, x: number, y: number): DiagramNode {
	const made = createNode(entry, { x: 0, y: 0 });
	const model = modelId && modelId !== entry.modelId ? catalog.libraries.get(entry.baseComponentId ?? entry.id)?.models.find((candidate) => candidate.id === modelId) : undefined;
	const node = model ? withModel(made, model) : made;
	return { ...node, x, y, data: { ...node.data, seriesAllowed: true } };
}

function partOf(catalog: PartsCatalog, componentId: string): PaletteEntry {
	const entry = catalog.palette.get(componentId);
	if (!entry) throw new Error(`The catalogue has no "${componentId}".`);
	return entry;
}

/** Lets the engine spread ports that have no set position, as it does for busbars. */
function spreadPorts(node: DiagramNode, ports: Omit<CatalogPort, 'offset'>[]): CatalogPort[] {
	const counts = new Map<string, number>();
	const engineNode = toEngineNode({ ...node, ports: [] });
	const placed = placePorts({
		...engineNode,
		ports: ports.map((port) => {
			const index = counts.get(port.side) ?? 0;
			counts.set(port.side, index + 1);
			return { id: port.id, type: port.type, ...(port.role ? { role: port.role } : {}), placement: { side: port.side }, index };
		})
	});
	const byId = new Map(placed.map((port) => [port.id, port]));
	return ports.map((port) => {
		const position = byId.get(port.id);
		const along = port.side === 'top' || port.side === 'bottom' ? (position?.x ?? 0) / node.width : (position?.y ?? 0) / node.height;
		return { ...port, offset: along };
	});
}

function makeBusbar(catalog: PartsCatalog, polarity: 'pos' | 'neg', inputs: number, rotation: number, kind: { posType: string; negType: string; rating: number; labels: [string, string]; markings: [string, string]; polarities: [string, string] }): DiagramNode {
	const entry = partOf(catalog, 'busbar');
	const isPos = polarity === 'pos';
	const type = isPos ? kind.posType : kind.negType;
	const made = createNode(entry, { x: 0, y: 0 });
	const model = isPos ? undefined : catalog.libraries.get('busbar')?.models.find((candidate) => candidate.id === 'busbar-dc-neg');
	const node = model ? withModel(made, model) : made;
	const ports: Omit<CatalogPort, 'offset'>[] = [
		...Array.from({ length: inputs }, (_, index): Omit<CatalogPort, 'offset'> => ({ id: `stud-${index}`, type, side: 'top', role: 'bus' })),
		{ id: 'takeoff', type, side: 'bottom', role: 'bus', marking: isPos ? kind.markings[0] : kind.markings[1] }
	];
	const properties = (node.modelProperties ?? []).map((property) => (property.id === 'max-rating' ? { ...property, value: `${kind.rating} A` } : property));
	return {
		...node,
		label: isPos ? kind.labels[0] : kind.labels[1],
		ports: spreadPorts(node, ports),
		...(properties.length > 0 ? { modelProperties: properties } : {}),
		data: { ...node.data, polarity: isPos ? kind.polarities[0] : kind.polarities[1], carries: { type }, 'max-rating': kind.rating, rotation }
	};
}

const BANK_BUSBAR = { posType: 'DC+', negType: 'DC-', rating: BANK_BUSBAR_RATING, labels: ['Bank Positive Busbar', 'Bank Negative Busbar'] as [string, string], markings: ['Bank +', 'Bank −'] as [string, string], polarities: ['dc+', 'dc-'] as [string, string] };
const ARRAY_BUSBAR = { posType: 'PV+', negType: 'PV-', rating: ARRAY_BUSBAR_RATING, labels: ['Array Positive Busbar', 'Array Negative Busbar'] as [string, string], markings: ['Array +', 'Array −'] as [string, string], polarities: ['pv+', 'pv-'] as [string, string] };

function originFor(options: GroupOptions, width: number, height: number, gapX: number, gapY: number): GridLayout {
	const { count, rows, cols, seriesDirection = 'rows', anchor, anchorMode = 'top-left' } = options;
	const grid = { count, rows, cols, width, height, gapX, gapY, order: seriesDirection };
	const first = layOutGrid({ ...grid, x: anchor.x, y: anchor.y });
	return anchorMode === 'center'
		? layOutGrid({ ...grid, x: anchor.x - first.bounds.width / 2, y: anchor.y - first.bounds.height / 2 })
		: first;
}

/** A battery bank: strings in series, joined in parallel by busbars or by linking each to the next. */
export function buildBank(options: BankOptions, catalog: PartsCatalog): BuildResult<BuiltBank> {
	const { entry, modelId, count, series, rows, cols, parallelMode, orientation = 'vertical' } = options;
	if (!Number.isInteger(count) || count < 1) return { error: 'Choose at least one battery.' };
	if (count % series !== 0) return { error: `${count} batteries do not divide into strings of ${series}.` };
	if (rows * cols < count) return { error: `A ${rows} x ${cols} arrangement cannot hold ${count} batteries.` };
	const sample = makeUnit(entry, modelId, catalog, 0, 0);
	const sampleTerminals = terminalPair(sample, 'DC+', 'DC-');
	if (!sampleTerminals) return { error: `"${sample.label}" has no DC+ and DC− terminal pair, so it cannot be wired into a bank.` };
	const { gapX, gapY } = gaps([sampleTerminals.pos.side, sampleTerminals.neg.side]);
	const plan = planStrings(count, series, parallelMode === 'busbar');
	const grid = originFor(options, sample.width, sample.height, gapX, gapY);
	const batteries = grid.positions.map((point) => makeUnit(entry, modelId, catalog, point.x, point.y));
	const pos = (unit: number): PortRef => {
		const node = batteries[unit] as DiagramNode;
		return refOf(node, (terminalPair(node, 'DC+', 'DC-') as { pos: CatalogPort }).pos);
	};
	const neg = (unit: number): PortRef => {
		const node = batteries[unit] as DiagramNode;
		return refOf(node, (terminalPair(node, 'DC+', 'DC-') as { neg: CatalogPort }).neg);
	};
	const wires: DiagramWire[] = [];
	for (const link of plan.seriesLinks) wires.push(makeWire(pos(link.from), neg(link.to)));
	for (const link of plan.parallelLinks) wires.push(link.polarity === 'pos' ? makeWire(pos(link.from), pos(link.to)) : makeWire(neg(link.from), neg(link.to)));
	const nodes = [...batteries];
	let bounds = grid.bounds;
	let takeoff: Takeoff | null = null;
	if (plan.needsCombiner) {
		const isHorizontal = orientation === 'horizontal';
		const centerX = grid.bounds.x + grid.bounds.width / 2;
		const centerY = grid.bounds.y + grid.bounds.height / 2;
		const posRotation = isHorizontal ? 180 : 90;
		const negRotation = isHorizontal ? 0 : 270;
		const place = (polarity: 'pos' | 'neg', rotation: number): DiagramNode => {
			const bar = makeBusbar(catalog, polarity, plan.parallel, rotation, BANK_BUSBAR);
			const direction = polarity === 'pos' ? -1 : 1;
			const x = isHorizontal ? centerX : centerX + direction * (grid.bounds.width / 2 + BANK_BUSBAR_GAP + bar.height / 2);
			const y = isHorizontal ? centerY + direction * (grid.bounds.height / 2 + BANK_BUSBAR_GAP + bar.height / 2) : centerY;
			return { ...bar, x: snapToGrid(x - bar.width / 2), y: snapToGrid(y - bar.height / 2) };
		};
		const posBar = place('pos', posRotation);
		const negBar = place('neg', negRotation);
		nodes.push(posBar, negBar);
		const studs = (bar: DiagramNode): CatalogPort[] => bar.ports.filter((port) => port.side === 'top');
		for (const string of plan.strings) {
			// The two bars face each other, so one of them counts its studs the other way round.
			const posStud = isHorizontal ? plan.parallel - 1 - string.index : string.index;
			const negStud = isHorizontal ? string.index : plan.parallel - 1 - string.index;
			const posPort = studs(posBar)[posStud];
			const negPort = studs(negBar)[negStud];
			if (!posPort || !negPort) return { error: 'The busbar has fewer studs than the bank has strings.' };
			wires.push(makeWire(pos(string.pos), refOf(posBar, posPort)), makeWire(neg(string.neg), refOf(negBar, negPort)));
		}
		const outputOf = (bar: DiagramNode): CatalogPort => bar.ports.find((port) => port.side === 'bottom') as CatalogPort;
		takeoff = { pos: refOf(posBar, outputOf(posBar)), neg: refOf(negBar, outputOf(negBar)) };
		bounds = withRotated(bounds, [posBar, negBar]);
	} else {
		const last = plan.strings[plan.strings.length - 1];
		const first = plan.strings[0];
		if (last && first) takeoff = { pos: pos(last.pos), neg: neg(first.neg) };
	}
	return { nodes, wires, batteryNodeIds: batteries.map((node) => node.id), hasBusbars: plan.needsCombiner, takeoff, bounds };
}

function withRotated(bounds: Rect, nodes: DiagramNode[]): Rect {
	const boxes = nodes.map(nodeBounds);
	const left = Math.min(bounds.x, ...boxes.map((box) => box.x));
	const top = Math.min(bounds.y, ...boxes.map((box) => box.y));
	const right = Math.max(bounds.x + bounds.width, ...boxes.map((box) => box.x + box.width));
	const bottom = Math.max(bounds.y + bounds.height, ...boxes.map((box) => box.y + box.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

export function canCombine(mode: CombineMode, strings: number): boolean {
	if (strings <= 1) return false;
	if (mode === 'mc4') return MC4_BY_STRINGS[strings] !== undefined;
	if (mode === 'combiner-box') return strings <= COMBINER_BOX_WAYS;
	return true;
}

function makePart(catalog: PartsCatalog, componentId: string, x: number, y: number, rotation?: number): DiagramNode {
	const node = createNode(partOf(catalog, componentId), { x: 0, y: 0 });
	return { ...node, x, y, data: { ...node.data, ...(rotation ? { rotation } : {}) } };
}

function makeStringFuse(catalog: PartsCatalog, centerX: number, centerY: number, length: number, isUpright: boolean): DiagramNode {
	const entry = partOf(catalog, 'inline-mc4-fuse');
	const height = Math.max(FUSE_MIN_LENGTH, Math.round(length * FUSE_SCALE));
	const width = Math.round(height * (entry.width / entry.height));
	const node = makePart(catalog, 'inline-mc4-fuse', 0, 0, isUpright ? 0 : 90);
	return { ...node, width, height, x: snapToGrid(centerX - width / 2), y: snapToGrid(centerY - height / 2) };
}

/** A solar array: strings in series, combined by MC4 branches, a combiner box or busbars, with optional fuses. */
export function buildArray(options: ArrayOptions, catalog: PartsCatalog): BuildResult<BuiltArray> {
	const { entry, modelId, count, series, rows, cols, combineMode, fuseStrings = false, orientation = 'vertical' } = options;
	if (!Number.isInteger(count) || count < 1) return { error: 'Choose at least one panel.' };
	if (!Number.isInteger(series) || series < 1 || count % series !== 0) return { error: `${count} panels do not divide into strings of ${series}.` };
	if (rows * cols < count) return { error: `A ${rows} × ${cols} arrangement cannot hold ${count} panels.` };
	const strings = count / series;
	if (combineMode === 'mc4' && strings > 1 && !MC4_BY_STRINGS[strings]) {
		return { error: `MC4 branch connectors join 2, 3 or 4 strings — not ${strings}. Use a combiner box or busbars.` };
	}
	if (combineMode === 'combiner-box' && strings > COMBINER_BOX_WAYS) {
		return { error: `A combiner box takes at most ${COMBINER_BOX_WAYS} strings, not ${strings}. Use busbars.` };
	}
	const sample = makeUnit(entry, modelId, catalog, 0, 0);
	const sampleTerminals = terminalPair(sample, 'PV+', 'PV-');
	if (!sampleTerminals) return { error: `"${sample.label}" has no PV+ and PV− terminal pair, so it cannot be wired into an array.` };
	const { gapX, gapY } = gaps([sampleTerminals.pos.side, sampleTerminals.neg.side]);
	const plan = planStrings(count, series, combineMode !== 'none');
	const grid = originFor(options, sample.width, sample.height, gapX, gapY);
	const panels = grid.positions.map((point) => makeUnit(entry, modelId, catalog, point.x, point.y));
	const pos = (unit: number): PortRef => {
		const node = panels[unit] as DiagramNode;
		return refOf(node, (terminalPair(node, 'PV+', 'PV-') as { pos: CatalogPort }).pos);
	};
	const neg = (unit: number): PortRef => {
		const node = panels[unit] as DiagramNode;
		return refOf(node, (terminalPair(node, 'PV+', 'PV-') as { neg: CatalogPort }).neg);
	};
	const wires: DiagramWire[] = [];
	for (const link of plan.seriesLinks) wires.push(makeWire(pos(link.from), neg(link.to)));
	for (const link of plan.parallelLinks) wires.push(link.polarity === 'pos' ? makeWire(pos(link.from), pos(link.to)) : makeWire(neg(link.from), neg(link.to)));
	const nodes = [...panels];
	const fuseNodeIds: string[] = [];
	const panelIds = panels.map((node) => node.id);
	if (!plan.needsCombiner) {
		const last = plan.strings[plan.strings.length - 1];
		const first = plan.strings[0];
		return {
			nodes,
			wires,
			panelNodeIds: panelIds,
			combinerKind: null,
			fuseNodeIds,
			takeoff: last && first ? { pos: pos(last.pos), neg: neg(first.neg) } : null,
			bounds: grid.bounds
		};
	}
	const isHorizontal = orientation === 'horizontal';
	const centerX = grid.bounds.x + grid.bounds.width / 2;
	const centerY = grid.bounds.y + grid.bounds.height / 2;
	const fuseUpright = combineMode === 'combiner-box' || isHorizontal;
	const fuseRoom = Math.max(FUSE_MIN_LENGTH, Math.round((fuseUpright ? sample.width : sample.height) * FUSE_SCALE));
	const gap = fuseStrings ? Math.max(FUSED_COMBINER_GAP, fuseRoom + FUSE_CLEARANCE) : ARRAY_COMBINER_GAP;
	const besideGrid = (polarity: 'pos' | 'neg', width: number, height: number): Point => {
		const direction = polarity === 'pos' ? 1 : -1;
		const x = isHorizontal ? centerX : centerX + direction * (grid.bounds.width / 2 + gap + width / 2);
		const y = isHorizontal ? centerY + direction * (grid.bounds.height / 2 + gap + height / 2) : centerY;
		return { x: snapToGrid(x - width / 2), y: snapToGrid(y - height / 2) };
	};
	const portsOn = (node: DiagramNode, side: PortSide, type?: string): CatalogPort[] => node.ports.filter((port) => port.side === side && (type === undefined || port.type === type));

	let posBar: DiagramNode;
	let negBar: DiagramNode;
	let inputFor: (polarity: 'pos' | 'neg', string: number) => CatalogPort | undefined;
	let outputFor: (polarity: 'pos' | 'neg') => CatalogPort | undefined;
	let bounds = grid.bounds;
	let combinerKind: BuiltArray['combinerKind'];

	if (combineMode === 'combiner-box') {
		const measure = makePart(catalog, 'solar-combiner-box', 0, 0);
		const boxCenterX = grid.bounds.x + grid.bounds.width / 2;
		const boxCenterY = grid.bounds.y + grid.bounds.height + gap + measure.height / 2;
		const box = makePart(catalog, 'solar-combiner-box', snapToGrid(boxCenterX - measure.width / 2), snapToGrid(boxCenterY - measure.height / 2), 180);
		nodes.push(box);
		posBar = box;
		negBar = box;
		combinerKind = 'combiner-box';
		inputFor = (polarity, string) => {
			const ports = portsOn(box, 'bottom', polarity === 'pos' ? 'PV+' : 'PV-');
			return ports[ports.length - 1 - string];
		};
		outputFor = (polarity) => portsOn(box, 'top', polarity === 'pos' ? 'PV+' : 'PV-')[0];
		const left = Math.min(bounds.x, boxCenterX - measure.width / 2);
		bounds = {
			x: left,
			y: bounds.y,
			width: Math.max(bounds.x + bounds.width, boxCenterX + measure.width / 2) - left,
			height: boxCenterY + measure.height / 2 - bounds.y
		};
	} else if (combineMode === 'mc4') {
		const componentId = MC4_BY_STRINGS[strings] as string;
		const posRotation = isHorizontal ? 180 : 90;
		const negRotation = isHorizontal ? 0 : 270;
		const measure = makePart(catalog, componentId, 0, 0);
		const footprint = isHorizontal ? { width: measure.width, height: measure.height } : { width: measure.height, height: measure.width };
		const makeBranch = (polarity: 'pos' | 'neg', rotation: number): DiagramNode => {
			const at = besideGrid(polarity, footprint.width, footprint.height);
			const made = makePart(catalog, componentId, at.x, at.y, rotation);
			const type = polarity === 'pos' ? 'PV+' : 'PV-';
			return {
				...made,
				label: polarity === 'pos' ? 'Array Combiner (PV+)' : 'Array Combiner (PV−)',
				ports: made.ports.map((port) => ({ ...port, type })),
				data: {
					...made.data,
					polarity: polarity === 'pos' ? 'pv+' : 'pv-',
					positiveInputCount: polarity === 'pos' ? strings : 0,
					negativeInputCount: polarity === 'neg' ? strings : 0
				}
			};
		};
		posBar = makeBranch('pos', posRotation);
		negBar = makeBranch('neg', negRotation);
		nodes.push(posBar, negBar);
		combinerKind = 'mc4';
		inputFor = (polarity, string) => {
			const ports = portsOn(polarity === 'pos' ? posBar : negBar, 'bottom');
			const reversed = isHorizontal ? polarity === 'pos' : polarity === 'neg';
			return ports[reversed ? ports.length - 1 - string : string];
		};
		outputFor = (polarity) => portsOn(polarity === 'pos' ? posBar : negBar, 'top')[0];
		bounds = withRotated(bounds, [posBar, negBar]);
	} else {
		const posRotation = isHorizontal ? 0 : 270;
		const negRotation = isHorizontal ? 180 : 90;
		const makeBar = (polarity: 'pos' | 'neg', rotation: number): DiagramNode => {
			const bar = makeBusbar(catalog, polarity, strings, rotation, ARRAY_BUSBAR);
			const footprint = isHorizontal ? { width: bar.width, height: bar.height } : { width: bar.height, height: bar.width };
			const at = besideGrid(polarity, footprint.width, footprint.height);
			const middle = { x: at.x + footprint.width / 2, y: at.y + footprint.height / 2 };
			return { ...bar, x: snapToGrid(middle.x - bar.width / 2), y: snapToGrid(middle.y - bar.height / 2) };
		};
		posBar = makeBar('pos', posRotation);
		negBar = makeBar('neg', negRotation);
		nodes.push(posBar, negBar);
		combinerKind = 'busbar';
		inputFor = (polarity, string) => {
			const ports = portsOn(polarity === 'pos' ? posBar : negBar, 'top');
			const reversed = isHorizontal ? polarity === 'neg' : polarity === 'pos';
			return ports[reversed ? ports.length - 1 - string : string];
		};
		outputFor = (polarity) => portsOn(polarity === 'pos' ? posBar : negBar, 'bottom')[0];
		bounds = withRotated(bounds, [posBar, negBar]);
	}

	for (const string of plan.strings) {
		const posInput = inputFor('pos', string.index);
		const negInput = inputFor('neg', string.index);
		if (!posInput || !negInput) return { error: 'The combiner has fewer inputs than the array has strings.' };
		if (!fuseStrings) {
			wires.push(makeWire(pos(string.pos), refOf(posBar, posInput)), makeWire(neg(string.neg), refOf(negBar, negInput)));
			continue;
		}
		const panel = panels[string.pos] as DiagramNode;
		const fuseX = fuseUpright ? panel.x + panel.width / 2 : grid.bounds.x + grid.bounds.width + gap / 2;
		const fuseY = fuseUpright ? grid.bounds.y + grid.bounds.height + gap / 2 : panel.y + panel.height / 2;
		const fuse = makeStringFuse(catalog, fuseX, fuseY, fuseUpright ? panel.width : panel.height, fuseUpright);
		const top = fuse.ports.find((port) => port.side === 'top') as CatalogPort;
		const bottom = fuse.ports.find((port) => port.side === 'bottom') as CatalogPort;
		const [fuseIn, fuseOut] = fuseUpright ? [top, bottom] : [bottom, top];
		nodes.push(fuse);
		fuseNodeIds.push(fuse.id);
		wires.push(makeWire(pos(string.pos), refOf(fuse, fuseIn)), makeWire(refOf(fuse, fuseOut), refOf(posBar, posInput)), makeWire(neg(string.neg), refOf(negBar, negInput)));
	}
	const posOut = outputFor('pos');
	const negOut = outputFor('neg');
	return {
		nodes,
		wires,
		panelNodeIds: panelIds,
		combinerKind,
		fuseNodeIds,
		takeoff: posOut && negOut ? { pos: refOf(posBar, posOut), neg: refOf(negBar, negOut) } : null,
		bounds
	};
}

// Replacing what's on the canvas -----------------------------------------------

interface ExternalConnection {
	polarity: 'pos' | 'neg' | null;
	outsideNodeId: string;
	outsidePortId: string;
}

export interface ExistingGroup {
	allIds: string[];
	unitIds: string[];
	externalConnections: ExternalConnection[];
	anchor: Point;
	count: number;
	componentId: string;
	modelId?: string;
}

const isBattery = (node: DiagramNode): boolean => node.type === 'battery';
const isPanel = (node: DiagramNode): boolean => node.type === 'solarPanel';
const isArrayCombiner = (node: DiagramNode): boolean =>
	node.type === 'combinerBox' || node.type === 'mc4' || (node.type === 'busbar' && String(node.data['polarity'] ?? '').startsWith('pv'));
const isStringFuse = (node: DiagramNode): boolean => node.componentId === 'inline-mc4-fuse';

function collectGroup(doc: DiagramDoc, seedId: string, isUnit: (node: DiagramNode) => boolean, joins: (node: DiagramNode) => boolean, polarityOf: (node: DiagramNode, port: CatalogPort | undefined) => 'pos' | 'neg' | null, sameKind: (seed: DiagramNode, node: DiagramNode) => boolean): ExistingGroup | null {
	const byId = new Map(doc.nodes.map((node) => [node.id, node]));
	const seed = byId.get(seedId);
	if (!seed || !isUnit(seed)) return null;
	const units = new Set([seedId]);
	const joiners = new Set<string>();
	const queue = [seedId];
	while (queue.length > 0) {
		const current = queue.shift() as string;
		for (const wire of doc.wires) {
			const other = wire.sourceNodeId === current ? wire.targetNodeId : wire.targetNodeId === current ? wire.sourceNodeId : null;
			const node = other ? byId.get(other) : undefined;
			if (!node) continue;
			if (isUnit(node)) {
				if (sameKind(seed, node) && !units.has(node.id)) {
					units.add(node.id);
					queue.push(node.id);
				}
			} else if (joins(node) && !joiners.has(node.id)) {
				joiners.add(node.id);
				queue.push(node.id);
			}
		}
	}
	const all = new Set([...units, ...joiners]);
	const externalConnections: ExternalConnection[] = [];
	for (const wire of doc.wires) {
		const fromInside = all.has(wire.sourceNodeId);
		if (fromInside === all.has(wire.targetNodeId)) continue;
		const insideNode = byId.get(fromInside ? wire.sourceNodeId : wire.targetNodeId);
		const insidePortId = fromInside ? wire.sourcePortId : wire.targetPortId;
		if (!insideNode) continue;
		externalConnections.push({
			polarity: polarityOf(insideNode, insideNode.ports.find((port) => port.id === insidePortId)),
			outsideNodeId: fromInside ? wire.targetNodeId : wire.sourceNodeId,
			outsidePortId: fromInside ? wire.targetPortId : wire.sourcePortId
		});
	}
	const unitNodes = [...units].flatMap((id) => byId.get(id) ?? []);
	return {
		allIds: [...all],
		unitIds: [...units],
		externalConnections,
		anchor: { x: Math.min(...unitNodes.map((node) => node.x)), y: Math.min(...unitNodes.map((node) => node.y)) },
		count: unitNodes.length,
		componentId: seed.componentId,
		...(seed.modelId ? { modelId: seed.modelId } : {})
	};
}

/** The bank a battery belongs to, with the busbars joining it. A vehicle's own battery stays out of a house bank. */
export function findBank(doc: DiagramDoc, batteryId: string): ExistingGroup | null {
	const onVehicle = vehicleBatteryIds(doc);
	return collectGroup(
		doc,
		batteryId,
		isBattery,
		(node) => node.type === 'busbar',
		(_, port) => (port?.type === 'DC+' ? 'pos' : port?.type === 'DC-' ? 'neg' : null),
		(seed, node) => onVehicle.has(seed.id) === onVehicle.has(node.id)
	);
}

/** The array a panel belongs to, with its combiners and string fuses. */
export function findArray(doc: DiagramDoc, panelId: string): ExistingGroup | null {
	return collectGroup(
		doc,
		panelId,
		isPanel,
		(node) => isArrayCombiner(node) || isStringFuse(node),
		(node, port) => {
			const polarity = String(node.data['polarity'] ?? '');
			if (polarity === 'pv+') return 'pos';
			if (polarity === 'pv-') return 'neg';
			return port?.type === 'PV+' ? 'pos' : port?.type === 'PV-' ? 'neg' : null;
		},
		() => true
	);
}

const PLACEMENT_CLEARANCE = 50;
const PLACEMENT_STEP_X = 60;
const PLACEMENT_STEP_Y = 80;
const PLACEMENT_RINGS = 40;
const FIRST_GAP = 160;

const takesRoom = (node: DiagramNode): boolean => node.ports.length > 0;

function boundsOf(nodes: DiagramNode[]): Rect | null {
	if (nodes.length === 0) return null;
	const boxes = nodes.map(nodeBounds);
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	return { x: left, y: top, width: Math.max(...boxes.map((box) => box.x + box.width)) - left, height: Math.max(...boxes.map((box) => box.y + box.height)) - top };
}

/** Where a new group's top left corner can go, near where it was asked for, clear of everything else. */
function clearSpot(others: DiagramNode[], size: { width: number; height: number }, preferred: Point, role: 'storage' | 'solar', nearNodeId: string | undefined): Point {
	const placed = others.filter(takesRoom);
	const boxes = placed.map(nodeBounds);
	const overlaps = (x: number, y: number): boolean =>
		boxes.some(
			(box) =>
				x < box.x + box.width + PLACEMENT_CLEARANCE &&
				x + size.width + PLACEMENT_CLEARANCE > box.x &&
				y < box.y + box.height + PLACEMENT_CLEARANCE &&
				y + size.height + PLACEMENT_CLEARANCE > box.y
		);
	const snapped = { x: snapToGrid(preferred.x), y: snapToGrid(preferred.y) };
	if (!overlaps(snapped.x, snapped.y)) return snapped;
	const near = nearNodeId ? placed.find((node) => node.id === nearNodeId) : undefined;
	const sameRole = placed.filter((node) => (role === 'storage' ? isBattery(node) : isPanel(node)));
	let start = preferred;
	if (near) {
		const box = nodeBounds(near);
		start = { x: box.x + box.width + PLACEMENT_STEP_X, y: box.y };
	} else if (sameRole.length > 0) {
		const roleBoxes = sameRole.map(nodeBounds);
		const lefts = roleBoxes.map((box) => box.x).sort((a, b) => a - b);
		start = { x: lefts[Math.floor(lefts.length / 2)] as number, y: Math.max(...roleBoxes.map((box) => box.y + box.height)) + PLACEMENT_STEP_Y };
	}
	const stepX = size.width + PLACEMENT_STEP_X;
	const stepY = size.height + PLACEMENT_STEP_Y;
	for (let ring = 0; ring <= PLACEMENT_RINGS; ring++) {
		const candidates: { x: number; y: number; distance: number }[] = [];
		for (let dx = -ring; dx <= ring; dx++) {
			for (let dy = -ring; dy <= ring; dy++) {
				if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
				candidates.push({ x: start.x + dx * stepX, y: start.y + dy * stepY, distance: Math.hypot(dx * stepX, dy * stepY) });
			}
		}
		candidates.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x);
		for (const candidate of candidates) {
			const x = snapToGrid(candidate.x);
			const y = snapToGrid(candidate.y);
			if (!overlaps(x, y)) return { x, y };
		}
	}
	const all = boundsOf(placed);
	return all ? { x: snapToGrid(all.x), y: snapToGrid(all.y + all.height + FIRST_GAP) } : snapped;
}

export interface InsertResult {
	doc: DiagramDoc;
	insertedNodeIds: string[];
	reconnected: number;
}

/**
 * Puts a built group on the canvas. Given what it replaces, that goes, and the group's
 * take-off picks up whatever the old one was feeding, polarity by polarity.
 */
export function insertGroup(doc: DiagramDoc, built: BuiltGroup, replacing: ExistingGroup | null, role: 'storage' | 'solar', seedId?: string): InsertResult {
	const replacedIds = new Set(replacing?.allIds ?? []);
	const keptNodes = doc.nodes.filter((node) => !replacedIds.has(node.id));
	const keptWires = doc.wires.filter((wire) => !replacedIds.has(wire.sourceNodeId) && !replacedIds.has(wire.targetNodeId));
	const box = boundsOf(built.nodes) ?? built.bounds;
	const spot = clearSpot(keptNodes, box, box, role, seedId);
	const dx = spot.x - box.x;
	const dy = spot.y - box.y;
	const placed = dx === 0 && dy === 0 ? built.nodes : built.nodes.map((node) => ({ ...node, x: node.x + dx, y: node.y + dy }));
	const reconnections: DiagramWire[] = [];
	if (replacing && built.takeoff) {
		for (const connection of replacing.externalConnections) {
			const end = connection.polarity === 'pos' ? built.takeoff.pos : connection.polarity === 'neg' ? built.takeoff.neg : null;
			if (end) reconnections.push(makeWire(end, { nodeId: connection.outsideNodeId, portId: connection.outsidePortId }));
		}
	}
	const nodes = [...keptNodes, ...placed];
	const incoming = [...built.wires, ...reconnections];
	// One at a time, so each new wire keeps clear of those before it.
	const routed: DiagramWire[] = [];
	for (const wire of incoming) routed.push({ ...wire, midpoints: routeAmong(nodes, wire, [...keptWires, ...routed], [...keptWires, ...incoming]) });
	const merged: DiagramDoc = { ...doc, nodes, wires: [...keptWires, ...routed] };
	const tidied = role === 'storage' ? tidyCorridors(merged, routed.map((wire) => wire.id)) : merged;
	return { doc: tidied, insertedNodeIds: placed.map((node) => node.id), reconnected: reconnections.length };
}
