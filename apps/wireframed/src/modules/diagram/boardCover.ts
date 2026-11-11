import type { CatalogPort, ModelProperty, PaletteEntry } from '@/modules/catalog';
import { componentCapabilities, portAnchor, rerouteAround, rerouteAuto } from '@/modules/engine';
import {
	BOARD_COMPONENT_ID,
	blockHeight,
	blockWidth,
	boardDevicesOf,
	boardLayout,
	feedsOwnWay,
	GROUND_OFFSET,
	newBoardDevice,
	placeBoardPorts,
	railOrder,
	wayDevices,
	wayMarking,
	waySides,
	type BoardDevice,
	type BoardDeviceType
} from './board';
import boardParts from './board-parts.json';
import { propertyBase } from './components';
import { jointRole } from './joints';
import { assignCableTags, createNode, snapToGrid } from './operations';
import { barPosition, COMB_HEIGHT, COMB_PATTERNS, COMB_REACH, PANEL_ID, panelTerminals, railsOf, rowHeight, SLOT_PITCH, syncPanelTerminals, type BarPosition } from './panel';
import type { DiagramDoc, DiagramNode, DiagramWire, Point } from './types';

/**
 * Taking a board's cover off and putting it back. `board-cover-cases.json` holds the expected answer
 * for each kind of board, and `boardCover.test.ts` holds this file to it.
 */

const PANEL_MARGIN = 60;
const COMB_SIZES = ['din-comb-4p', 'din-comb-3p', 'din-comb-2p', 'din-comb-1p'];
const COMB_POLES = new Set(['L', 'L1', 'L2', 'L3', 'N']);
const LINE_TYPES = new Set(['L', 'L1', 'L2', 'L3']);
const ALIGNED = 1;
const MAIN_SWITCH_ID = 'ac-din-main-switch';
const ONE_MAIN_SWITCH = 'A board takes one main switch.';

interface Scene {
	nodes: DiagramNode[];
	wires: DiagramWire[];
}

interface PortRef {
	nodeId: string;
	portId: string;
}

const uuid = (): string => crypto.randomUUID();
const portOf = (node: DiagramNode, role: string, type: string): CatalogPort | undefined => node.ports.find((port) => port.role === role && port.type === type);
const defaultBreaker = (): BoardDevice => ({ id: uuid(), type: 'mcb', label: '', ratedCurrent: '16 A', tripCurve: 'B', poles: 'Single' });

function cable(from: DiagramNode, fromPort: CatalogPort | undefined, to: DiagramNode, toPort: CatalogPort | undefined): DiagramWire[] {
	if (!fromPort || !toPort) return [];
	return [{ id: uuid(), sourceNodeId: from.id, sourcePortId: fromPort.id, targetNodeId: to.id, targetPortId: toPort.id, midpoints: [], routingMode: 'auto' }];
}

const isOnPort = (wire: DiagramWire, nodeId: string, portId: string): boolean => (wire.sourceNodeId === nodeId && wire.sourcePortId === portId) || (wire.targetNodeId === nodeId && wire.targetPortId === portId);

function moveEnd(wire: DiagramWire, nodeId: string, portId: string, to: PortRef): DiagramWire {
	return wire.sourceNodeId === nodeId && wire.sourcePortId === portId ? { ...wire, sourceNodeId: to.nodeId, sourcePortId: to.portId } : { ...wire, targetNodeId: to.nodeId, targetPortId: to.portId };
}

/** The part as it's fitted: its bare component, with no model and no choices made. */
function barePart(id: keyof typeof boardParts, entries: Map<string, PaletteEntry>): DiagramNode | null {
	const entry = entries.get(id);
	if (!entry) return null;
	const { modelId: _modelId, subtitle: _subtitle, ...node } = createNode(entry, { x: 0, y: 0 });
	const part = boardParts[id];
	const termination = entry.ports[0]?.termination;
	return {
		...node,
		id: uuid(),
		ports: part.ports.map((port) => ({ ...port, side: port.side as CatalogPort['side'], ...(termination ? { termination: { ...termination } } : {}) })),
		modelProperties: part.properties.map((property) => ({ ...property })) as ModelProperty[],
		data: { ...part.data, ...(entry.data['dinGeometry'] === undefined ? {} : { dinGeometry: entry.data['dinGeometry'] }) }
	};
}

function withValues(node: DiagramNode, values: Record<string, string | undefined>): DiagramNode {
	return { ...node, modelProperties: node.modelProperties?.map((property) => (values[property.id] ? { ...property, value: values[property.id] as string } : property)) ?? [] };
}

function moduleFor(device: BoardDevice, entries: Map<string, PaletteEntry>): DiagramNode | null {
	const make = (id: keyof typeof boardParts, values: Record<string, string | undefined>): DiagramNode | null => {
		const part = barePart(id, entries);
		return part && withValues(part, values);
	};
	let module: DiagramNode | null;
	switch (device.type) {
		case 'isolator':
			module = make(MAIN_SWITCH_ID, { 'max-rating': device.ratedCurrent, poles: device.poles });
			break;
		case 'spd':
			module = make('spd', { type: device.spdType });
			break;
		case 'rcd':
			module = make('rcd', { 'rated-current': device.ratedCurrent, 'residual-current': device.residualCurrent, type: device.rcdType });
			break;
		case 'rcbo':
			module = make('rcbo', { 'rated-current': device.ratedCurrent, 'trip-curve': device.tripCurve, 'residual-current': device.residualCurrent, type: device.rcdType });
			break;
		default:
			module = make(device.poles === 'Double' ? 'ac-mcb-double' : 'ac-mcb', { 'rated-current': device.ratedCurrent, 'trip-curve': device.tripCurve });
	}
	if (!module) return null;
	return { ...module, data: { ...module.data, boardDevice: { type: device.type }, ...(device.label ? { circuitLabel: device.label } : {}) } };
}

const slotsOf = (node: DiagramNode): number => Math.max(1, Math.round(node.width / SLOT_PITCH));

/** A label someone gave the board stays. One still called what its part is takes the new part's name. */
function carriedLabel(node: DiagramNode, entries: Map<string, PaletteEntry>, toId: string): string {
	const own = entries.get(node.componentId)?.label;
	return node.label && node.label !== own ? node.label : (entries.get(toId)?.label ?? '');
}

function shareOut<T>(items: T[], groups: number): T[][] {
	const size = Math.ceil(items.length / Math.max(1, groups));
	return Array.from({ length: Math.max(1, groups) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

/** Whether a list needs a main switch adding before it can feed the board. */
function needsMainSwitch(devices: BoardDevice[], added: number): boolean {
	if (devices.some((device) => device.type === 'isolator')) return false;
	const residual = devices.filter((device) => device.type === 'rcd');
	if (residual.some((device) => !feedsOwnWay(device, devices))) return false;
	return !(residual.length === 1 && added === 0 && !devices.some((device) => device.type === 'mcb' || device.type === 'rcbo'));
}

// Rails and combs -------------------------------------------------------------

const rail = (host: DiagramNode, row = 0) => {
	const rails = railsOf(host);
	return rails[Math.min(Math.max(row, 0), rails.length - 1)] as ReturnType<typeof railsOf>[number];
};

const isOnRail = (node: DiagramNode, host: DiagramNode): boolean => jointRole(node) === 'din-device' && node.data['attachedToId'] === host.id;

function railRow(module: DiagramNode, host: DiagramNode): number {
	const y = module.y + module.height / 2;
	let best = 0;
	railsOf(host).forEach((candidate, index) => {
		if (Math.abs(candidate.centreY - y) < Math.abs(rail(host, best).centreY - y)) best = index;
	});
	return best;
}

function railSpan(module: DiagramNode, host: DiagramNode): { start: number; need: number } {
	const need = Math.max(1, Math.ceil(module.width / SLOT_PITCH));
	const strip = rail(host);
	const slots = Math.max(1, Math.floor(strip.width / SLOT_PITCH));
	const start = Math.round((module.x + module.width / 2 - strip.x) / SLOT_PITCH - need / 2);
	return { start: Math.min(Math.max(start, 0), Math.max(0, slots - need)), need };
}

function modulesOn(host: DiagramNode, nodes: DiagramNode[]): DiagramNode[] {
	return nodes.filter((node) => isOnRail(node, host)).sort((a, b) => railRow(a, host) - railRow(b, host) || railSpan(a, host).start - railSpan(b, host).start);
}

const supplyTerminals = (module: DiagramNode) =>
	module.ports
		.filter((port) => port.role === 'in')
		.map((port) => ({ port, point: portAnchor(module, port).point }))
		.sort((a, b) => a.point.x - b.point.x);

/** Whether a module's supply terminals land on a comb's pins, given the pole at slot `from`. */
function terminalsMatch(module: DiagramNode, host: DiagramNode, pattern: string[], from: number, phase: number): boolean {
	const { start, need } = railSpan(module, host);
	const terminals = supplyTerminals(module);
	if (terminals.length !== need) return false;
	const left = rail(host).x;
	return terminals.every((terminal, index) => {
		const slot = start + index;
		const pole = (((phase + slot - from) % pattern.length) + pattern.length) % pattern.length;
		return Math.abs(terminal.point.x - (left + slot * SLOT_PITCH + SLOT_PITCH / 2)) <= ALIGNED && terminal.port.type === pattern[pole];
	});
}

function combOn(moduleId: string, scene: Scene): DiagramNode | null {
	for (const wire of scene.wires) {
		if (wire.connectionType !== 'direct') continue;
		const otherId = wire.sourceNodeId === moduleId ? wire.targetNodeId : wire.targetNodeId === moduleId ? wire.sourceNodeId : null;
		const other = otherId ? scene.nodes.find((node) => node.id === otherId) : undefined;
		if (other && jointRole(other) === 'comb') return other;
	}
	return null;
}

function combSpan(comb: DiagramNode, host: DiagramNode) {
	const pattern = COMB_PATTERNS[comb.componentId] ?? ['L'];
	const first = [...comb.ports].sort((a, b) => (a.local?.x ?? 0) - (b.local?.x ?? 0))[0];
	return { start: Math.round((comb.x - rail(host).x) / SLOT_PITCH), ways: Math.max(1, Math.round(comb.width / SLOT_PITCH)), phase: Math.max(0, pattern.indexOf(first?.type ?? '')) };
}

interface CombPlan {
	componentId: string;
	hostId: string;
	start: number;
	ways: number;
	phase: number;
	moduleIds: string[];
	combId?: string;
}

/** A comb that takes a module on: one it already covers, or a stretch to the slot next to it. */
function growCombPlan(comb: DiagramNode, module: DiagramNode, scene: Scene): CombPlan | null {
	const host = scene.nodes.find((node) => node.id === comb.data['attachedToId']);
	const pattern = COMB_PATTERNS[comb.componentId];
	if (!host || !pattern || jointRole(module) !== 'din-device' || module.data['attachedToId'] !== host.id || combOn(module.id, scene) || railRow(module, host) !== railRow(comb, host)) return null;
	const span = combSpan(comb, host);
	const taken = railSpan(module, host);
	const after = taken.start + taken.need === span.start;
	const before = span.start + span.ways === taken.start;
	const pinY = comb.y + COMB_REACH;
	const covered = taken.start >= span.start && taken.start + taken.need <= span.start + span.ways && supplyTerminals(module).every((terminal) => Math.abs(terminal.point.y - pinY) <= ALIGNED);
	if ((!after && !before && !covered) || !terminalsMatch(module, host, pattern, span.start, span.phase)) return null;
	const base = { componentId: comb.componentId, hostId: host.id, moduleIds: [module.id], combId: comb.id };
	if (covered) return { ...base, ...span };
	const start = Math.min(span.start, taken.start);
	return { ...base, start, ways: span.ways + taken.need, phase: (((span.phase + start - span.start) % pattern.length) + pattern.length) % pattern.length };
}

/** A comb that could stand in for a cable between these two terminals, if there is one. */
function combPlan(from: PortRef, to: PortRef, scene: Scene): CombPlan | null {
	const a = scene.nodes.find((node) => node.id === from.nodeId);
	const b = scene.nodes.find((node) => node.id === to.nodeId);
	const portA = a?.ports.find((port) => port.id === from.portId);
	const portB = b?.ports.find((port) => port.id === to.portId);
	if (!a || !b || !portA || !portB || a.id === b.id) return null;
	const aIsComb = jointRole(a) === 'comb';
	const bIsComb = jointRole(b) === 'comb';
	if (portA.type !== portB.type || !COMB_POLES.has(portA.type) || (!aIsComb && portA.role !== 'in') || (!bIsComb && portB.role !== 'in') || (aIsComb && bIsComb)) return null;
	if (aIsComb || bIsComb) return growCombPlan(aIsComb ? a : b, aIsComb ? b : a, scene);
	if (jointRole(a) !== 'din-device' || jointRole(b) !== 'din-device') return null;
	const host = scene.nodes.find((node) => node.id === a.data['attachedToId']);
	if (!host || b.data['attachedToId'] !== host.id || combOn(a.id, scene) || combOn(b.id, scene) || railRow(a, host) !== railRow(b, host)) return null;
	const [left, right] = railSpan(a, host).start <= railSpan(b, host).start ? [a, b] : [b, a];
	const leftSpan = railSpan(left, host);
	const rightSpan = railSpan(right, host);
	if (leftSpan.start + leftSpan.need !== rightSpan.start) return null;
	for (const componentId of COMB_SIZES) {
		const pattern = COMB_PATTERNS[componentId] as string[];
		if (terminalsMatch(left, host, pattern, leftSpan.start, 0) && terminalsMatch(right, host, pattern, leftSpan.start, 0)) {
			return { componentId, hostId: host.id, start: leftSpan.start, ways: leftSpan.need + rightSpan.need, phase: 0, moduleIds: [left.id, right.id] };
		}
	}
	return null;
}

function combPin(type: string, index: number, termination: CatalogPort['termination'], width: number): CatalogPort {
	const x = index * SLOT_PITCH + SLOT_PITCH / 2;
	return { id: uuid(), type, side: 'top', offset: x / width, local: { x, y: COMB_REACH }, ...(termination ? { termination: { ...termination } } : {}) };
}

/** Fits or stretches the comb. Cables on the modules' supply terminals move onto its pins. */
function applyComb(plan: CombPlan, scene: Scene, entries: Map<string, PaletteEntry>): (Scene & { comb: DiagramNode }) | null {
	const host = scene.nodes.find((node) => node.id === plan.hostId);
	const pattern = COMB_PATTERNS[plan.componentId];
	const entry = entries.get(plan.componentId);
	const modules = plan.moduleIds.flatMap((id) => scene.nodes.filter((node) => node.id === id));
	if (!host || !pattern || !entry || modules.length !== plan.moduleIds.length) return null;
	const first = modules[0] as DiagramNode;
	const x = rail(host).x + plan.start * SLOT_PITCH;
	const y = snapToGrid(first.y) - COMB_REACH;
	const width = plan.ways * SLOT_PITCH;
	const termination = entry.ports[0]?.termination;
	const poleAt = (index: number) => pattern[(plan.phase + index) % pattern.length] as string;
	const existing = plan.combId ? scene.nodes.find((node) => node.id === plan.combId) : undefined;
	let comb: DiagramNode;
	if (existing) {
		const span = combSpan(existing, host);
		const bySlot = new Map(existing.ports.map((port) => [span.start + Math.round(((port.local?.x ?? 0) - SLOT_PITCH / 2) / SLOT_PITCH), port]));
		const ports = Array.from({ length: plan.ways }, (_, index) => {
			const pin = combPin(poleAt(index), index, termination, width);
			const kept = bySlot.get(plan.start + index);
			return kept ? { ...kept, side: pin.side, offset: pin.offset, ...(pin.local ? { local: pin.local } : {}) } : pin;
		});
		comb = { ...existing, x, y, width, height: COMB_HEIGHT, ports, data: { ...existing.data, combPhase: plan.phase } };
	} else {
		comb = {
			...createNode(entry, { x: 0, y: 0 }),
			x,
			y,
			width,
			height: COMB_HEIGHT,
			ports: Array.from({ length: plan.ways }, (_, index) => combPin(poleAt(index), index, termination, width)),
			data: { ...entry.data, combPhase: plan.phase, attachedToId: host.id }
		};
	}
	const pinFor = new Map<string, CatalogPort>();
	const joints: DiagramWire[] = [];
	for (const module of modules) {
		const { start } = railSpan(module, host);
		supplyTerminals(module).forEach((terminal, index) => {
			const pin = comb.ports[start + index - plan.start] as CatalogPort;
			pinFor.set(terminal.port.id, pin);
			joints.push({ id: uuid(), sourceNodeId: comb.id, sourcePortId: pin.id, targetNodeId: module.id, targetPortId: terminal.port.id, midpoints: [], routingMode: 'auto', connectionType: 'direct' });
		});
	}
	const isModule = (id: string) => modules.some((module) => module.id === id);
	const wires = scene.wires.map((wire) => {
		if (wire.connectionType === 'direct') return wire;
		const source = isModule(wire.sourceNodeId) ? pinFor.get(wire.sourcePortId) : undefined;
		const target = isModule(wire.targetNodeId) ? pinFor.get(wire.targetPortId) : undefined;
		if (!source && !target) return wire;
		return { ...wire, ...(source ? { sourceNodeId: comb.id, sourcePortId: source.id } : {}), ...(target ? { targetNodeId: comb.id, targetPortId: target.id } : {}) };
	});
	return { nodes: existing ? scene.nodes.map((node) => (node.id === comb.id ? comb : node)) : [...scene.nodes, comb], wires: [...wires, ...joints], comb };
}

/** What a wire between these two terminals could be instead, asked before any wire is added. */
export interface CombOffer extends CombPlan {
	kind: 'new' | 'extend' | 'bolt';
}

export function combOfferFor(doc: DiagramDoc, from: PortRef, to: PortRef): CombOffer | null {
	const plan = combPlan(from, to, doc);
	if (!plan) return null;
	const comb = plan.combId ? doc.nodes.find((node) => node.id === plan.combId) : undefined;
	const host = doc.nodes.find((node) => node.id === plan.hostId);
	return { ...plan, kind: !comb || !host ? 'new' : combSpan(comb, host).ways === plan.ways ? 'bolt' : 'extend' };
}

/** A comb's pin sits exactly over the terminal it's bolted to, so a wire dropped there means the pin. */
export function combPinOver(doc: DiagramDoc, ref: PortRef): PortRef {
	for (const wire of doc.wires) {
		if (wire.connectionType !== 'direct') continue;
		const isTarget = wire.targetNodeId === ref.nodeId && wire.targetPortId === ref.portId;
		const isSource = wire.sourceNodeId === ref.nodeId && wire.sourcePortId === ref.portId;
		if (!isTarget && !isSource) continue;
		const otherId = isTarget ? wire.sourceNodeId : wire.targetNodeId;
		if (jointRole(doc.nodes.find((node) => node.id === otherId)) === 'comb') return { nodeId: otherId, portId: isTarget ? wire.sourcePortId : wire.targetPortId };
	}
	return ref;
}

const COMB_OFFER_WORDS: Record<CombOffer['kind'], { title: string; body: (poles: number) => string; action: string }> = {
	new: {
		title: 'Fit a comb busbar?',
		body: (poles) => `A ${poles}-pole comb across these two modules joins their supply terminals with no cable to size or buy. A cable already on one of them moves onto the comb.`,
		action: 'Add comb'
	},
	extend: { title: 'Extend the comb busbar?', body: () => 'The comb grows by this module to take its supply terminals, the way a comb is cut to length on a real board.', action: 'Extend comb' },
	bolt: { title: 'Bolt it to the comb?', body: () => "The comb's pins are already over this module's supply terminals. Bolting them joins it to the comb with no cable.", action: 'Bolt to comb' }
};

export function combOfferWords(offer: CombOffer): { title: string; body: string; action: string } {
	const words = COMB_OFFER_WORDS[offer.kind];
	return { title: words.title, body: words.body(COMB_PATTERNS[offer.componentId]?.length ?? 1), action: words.action };
}

export function applyCombOffer(doc: DiagramDoc, offer: CombOffer, palette: PaletteEntry[]): DiagramDoc | null {
	const fitted = applyComb(offer, { nodes: doc.nodes, wires: doc.wires }, new Map(palette.map((entry) => [entry.id, entry])));
	return fitted ? rerouteAround({ ...doc, nodes: fitted.nodes, wires: assignCableTags(fitted.wires) }, [fitted.comb.id, ...offer.moduleIds]) : null;
}

// Cover off -------------------------------------------------------------------

export interface CoverOffResult {
	doc: DiagramDoc;
	addedBreakers: number;
	unratedBreakers: number;
	/** The rating of a main switch added because the list had none. */
	fittedMainSwitch?: string;
}

type OpenBoard = Scene & { touched: Set<string>; addedBreakers: number; unratedBreakers: number; fittedMainSwitch?: string };

function openBoard(nodeId: string, scene: Scene, palette: PaletteEntry[]): OpenBoard | null {
	const board = scene.nodes.find((node) => node.id === nodeId);
	if (!board || board.componentId !== BOARD_COMPONENT_ID) return null;
	const entries = new Map(palette.map((entry) => [entry.id, entry]));
	const panelEntry = entries.get(PANEL_ID);
	if (!panelEntry) return null;

	const supplyPorts = board.ports.filter((port) => port.role === 'in');
	const otherPorts = board.ports.filter((port) => port.role !== 'in' && port.role !== 'out');
	const byWay = new Map<number, CatalogPort[]>();
	for (const port of board.ports) {
		if (port.role === 'out') byWay.set(port.ordinal ?? 1, [...(byWay.get(port.ordinal ?? 1) ?? []), port]);
	}
	const ways = [...byWay.keys()].sort((a, b) => a - b).map((way) => byWay.get(way) as CatalogPort[]);
	const wayPort = (type: string) => ways.map((group) => group.find((port) => port.type === type));
	const isWired = (port: CatalogPort | undefined): boolean => !!port && scene.wires.some((wire) => isOnPort(wire, board.id, port.id));
	const lastWired = wayPort('L').reduce((last, port, index) => (isWired(port) ? index + 1 : last), 0);

	const devices = boardDevicesOf(board);
	const isolator = devices.find((device) => device.type === 'isolator');
	const breakers = devices.filter((device) => device.type === 'mcb' || device.type === 'rcbo');
	const unratedBreakers = breakers.filter((device) => !device.ratedCurrent?.trim()).length;
	const circuits = wayDevices(devices);
	const addedBreakers = Math.max(0, lastWired - circuits.length);
	for (let index = 0; index < addedBreakers; index++) {
		const added = defaultBreaker();
		breakers.push(added);
		circuits.push(added);
	}
	const make = (device: BoardDevice): DiagramNode => {
		const module = moduleFor(device, entries);
		if (!module) throw new Error(`The catalogue has no module for ${device.type}.`);
		return module;
	};
	const surgeDevices = devices.filter((device) => device.type === 'spd');
	const surgeModules = surgeDevices.map(make);
	const residualDevices = devices.filter((device) => device.type === 'rcd');
	const residualModules = residualDevices.map(make);
	const feeders = residualModules.filter((_, index) => !feedsOwnWay(residualDevices[index] as BoardDevice, devices));
	const breakerModules = breakers.map(make);
	const mainRating = Number(board.data['main-switch']);
	const fitted: BoardDevice | undefined = needsMainSwitch(devices, addedBreakers)
		? { id: uuid(), type: 'isolator', label: '', ratedCurrent: `${Number.isFinite(mainRating) && mainRating > 0 ? mainRating : 100} A`, poles: 'Double' }
		: undefined;
	const fittedModule = fitted && make(fitted);
	const main = isolator ? make(isolator) : (fittedModule ?? feeders[0] ?? residualModules[0]);
	if (!main) return null;
	const shares = shareOut(breakerModules, feeders.length);
	const moduleOfDevice = new Map<string, DiagramNode>([
		...(isolator ? ([[isolator.id, main]] as [string, DiagramNode][]) : []),
		...residualDevices.map((device, index): [string, DiagramNode] => [device.id, residualModules[index] as DiagramNode]),
		...breakers.map((device, index): [string, DiagramNode] => [device.id, breakerModules[index] as DiagramNode])
	]);
	const wiringOrder = [
		main,
		...surgeModules,
		...residualModules.filter((module) => module !== main && !feeders.includes(module)),
		...(feeders.length > 0 ? feeders.flatMap((feeder, index) => [...(feeder === main ? [] : [feeder]), ...(shares[index] as DiagramNode[])]) : breakerModules)
	];
	const anyDevice = new Map([...moduleOfDevice, ...surgeDevices.map((device, index): [string, DiagramNode] => [device.id, surgeModules[index] as DiagramNode])]);
	const listOrder = railOrder(devices).flatMap((device) => {
		const module = anyDevice.get(device.id);
		return module ? [module] : [];
	});
	const onRail = [...listOrder, ...wiringOrder.filter((module) => !listOrder.includes(module))];

	const layout = boardLayout(board);
	const used = onRail.reduce((sum, module) => sum + slotsOf(module), 0);
	const width = PANEL_MARGIN + Math.max(used, layout.slots) * SLOT_PITCH;
	const height = panelEntry.height;
	const unplaced = { ...createNode(panelEntry, { x: 0, y: 0 }), id: board.id, x: 0, y: 0, width, height, data: { ...panelEntry.data } };
	const zero = rail(unplaced);
	const panel: DiagramNode = {
		...unplaced,
		x: snapToGrid(board.x + layout.margin + layout.pad - zero.x),
		y: snapToGrid(board.y + layout.moduleY + layout.moduleHeight / 2 - zero.centreY),
		label: carriedLabel(board, entries, PANEL_ID),
		ports: panelTerminals(width, height, panelEntry.data, panelEntry.ports[0]?.termination ? { termination: panelEntry.ports[0].termination } : {})
	};
	const strip = rail(panel);
	let cursor = 0;
	const placed = onRail.map((module) => {
		const seated: DiagramNode = { ...module, x: strip.x + cursor * SLOT_PITCH, y: strip.centreY - module.height / 2, data: { ...module.data, attachedToId: panel.id } };
		cursor += slotsOf(module);
		return seated;
	});
	const placedOf = new Map(onRail.map((module, index) => [module, placed[index] as DiagramNode]));
	const seat = (module: DiagramNode): DiagramNode => placedOf.get(module) as DiagramNode;

	const neutralBar = panel.ports.filter((port) => port.type === 'N');
	const earthBar = panel.ports.filter((port) => port.type === 'PE');
	let nextNeutral = 1;
	let nextEarth = 0;
	const onNeutral = (): PortRef => ({ nodeId: panel.id, portId: (neutralBar[nextNeutral++ % neutralBar.length] as CatalogPort).id });
	const onEarth = (): PortRef => ({ nodeId: panel.id, portId: (earthBar[nextEarth++ % earthBar.length] as CatalogPort).id });
	const circuitModule = (way: number): DiagramNode | undefined => {
		const device = circuits[way];
		const module = device && moduleOfDevice.get(device.id);
		return module ? seat(module) : undefined;
	};
	const feederOf = (module: DiagramNode): DiagramNode => {
		const share = feeders.length > 0 ? shares.findIndex((group) => group.some((candidate) => candidate.id === module.id)) : -1;
		return share >= 0 ? seat(feeders[share] as DiagramNode) : seat(main);
	};
	const seatedMain = seat(main);
	const moves = new Map<string, PortRef>();
	for (const port of supplyPorts) {
		if (port.type === 'PE') moves.set(port.id, onEarth());
		else {
			const terminal = portOf(seatedMain, 'in', LINE_TYPES.has(port.type) ? 'L' : port.type);
			if (terminal) moves.set(port.id, { nodeId: seatedMain.id, portId: terminal.id });
		}
	}
	wayPort('L').forEach((port, way) => {
		if (!port) return;
		const module = circuitModule(way);
		const terminal = module && portOf(module, 'out', 'L');
		if (module && terminal) moves.set(port.id, { nodeId: module.id, portId: terminal.id });
	});
	wayPort('N').forEach((port, way) => {
		if (!port) return;
		const module = circuitModule(way);
		const terminal = module && portOf(module, 'out', 'N');
		const feeder = module && feederOf(module);
		const fromFeeder = feeder && feeders.length > 1 && feeder.id !== seat(feeders[0] as DiagramNode).id ? portOf(feeder, 'out', 'N') : undefined;
		if (module && terminal) moves.set(port.id, { nodeId: module.id, portId: terminal.id });
		else if (feeder && fromFeeder) moves.set(port.id, { nodeId: feeder.id, portId: fromFeeder.id });
		else moves.set(port.id, onNeutral());
	});
	wayPort('PE').forEach((port) => {
		if (port && !moves.has(port.id)) moves.set(port.id, onEarth());
	});
	for (const port of otherPorts) {
		if (port.type === 'GND' || port.type === 'PE') moves.set(port.id, onEarth());
		else if (port.type === 'N') moves.set(port.id, onNeutral());
	}

	const touched = new Set([panel.id, ...placed.map((module) => module.id)]);
	const outside: DiagramWire[] = [];
	for (const wire of scene.wires) {
		const isSource = wire.sourceNodeId === board.id;
		if (!isSource && wire.targetNodeId !== board.id) {
			outside.push(wire);
			continue;
		}
		const portId = isSource ? wire.sourcePortId : wire.targetPortId;
		const move = moves.get(portId);
		if (!move) continue;
		touched.add(isSource ? wire.targetNodeId : wire.sourceNodeId);
		outside.push(moveEnd(wire, board.id, portId, move));
	}

	const inside: DiagramWire[] = [];
	const out = (module: DiagramNode, type: string) => portOf(module, 'out', type);
	const into = (module: DiagramNode, type: string) => portOf(module, 'in', type);
	for (const module of surgeModules.map(seat)) {
		inside.push(...cable(seatedMain, out(seatedMain, 'L'), module, into(module, 'L')), ...cable(seatedMain, out(seatedMain, 'N'), module, into(module, 'N')), ...cable(module, into(module, 'PE'), panel, earthBar[nextEarth++ % earthBar.length]));
	}
	for (const module of residualModules.map(seat).filter((candidate) => candidate.id !== seatedMain.id)) {
		inside.push(...cable(seatedMain, out(seatedMain, 'L'), module, into(module, 'L')), ...cable(seatedMain, out(seatedMain, 'N'), module, into(module, 'N')));
	}
	const neutralFeed = feeders.length > 0 ? seat(feeders[0] as DiagramNode) : seatedMain;
	inside.push(...cable(neutralFeed, out(neutralFeed, 'N'), panel, neutralBar[0]));

	let drawn: Scene = { nodes: [...scene.nodes.filter((node) => node.id !== board.id), panel, ...placed], wires: [...outside, ...inside] };
	const feed = (children: DiagramNode[], parent: DiagramNode) => {
		const seated = children.map(seat);
		let comb: DiagramNode | undefined;
		const [firstChild, secondChild] = seated;
		if (firstChild && secondChild) {
			const firstLine = into(firstChild, 'L');
			const secondLine = into(secondChild, 'L');
			const plan = firstLine && secondLine ? combPlan({ nodeId: firstChild.id, portId: firstLine.id }, { nodeId: secondChild.id, portId: secondLine.id }, drawn) : null;
			const fittedComb = plan && applyComb(plan, drawn, entries);
			if (fittedComb) {
				drawn = fittedComb;
				let growing: DiagramNode = fittedComb.comb;
				for (const next of seated.slice(2)) {
					const pin: CatalogPort | undefined = growing.ports.find((port) => port.type === 'L');
					const terminal = into(next, 'L');
					const growth: CombPlan | null = pin && terminal ? combPlan({ nodeId: growing.id, portId: pin.id }, { nodeId: next.id, portId: terminal.id }, drawn) : null;
					const grown: (Scene & { comb: DiagramNode }) | null = growth && applyComb(growth, drawn, entries);
					if (!grown) break;
					drawn = grown;
					growing = grown.comb;
				}
				comb = growing;
				touched.add(comb.id);
			}
		}
		const onComb = comb ? new Set(drawn.wires.filter((wire) => wire.connectionType === 'direct' && wire.sourceNodeId === (comb as DiagramNode).id).map((wire) => wire.targetNodeId)) : new Set<string>();
		if (comb) {
			for (const type of ['L', 'N']) {
				const pin = comb.ports.find((port) => port.type === type);
				if (pin) drawn.wires.push(...cable(parent, out(parent, type), comb, pin));
			}
		}
		for (const module of seated.filter((candidate) => !onComb.has(candidate.id))) {
			drawn.wires.push(...cable(parent, out(parent, 'L'), module, into(module, 'L')), ...cable(parent, out(parent, 'N'), module, into(module, 'N')));
		}
	};
	if (feeders.length > 0) feeders.forEach((feeder, index) => feed(shares[index] as DiagramNode[], seat(feeder)));
	else feed(breakerModules, seatedMain);

	const rating = fittedModule?.modelProperties?.find((property) => property.id === 'max-rating')?.value;
	return { ...drawn, touched, addedBreakers, unratedBreakers, ...(fittedModule ? { fittedMainSwitch: rating ?? '' } : {}) };
}

/** Takes the cover off: the list of devices becomes real modules on a board, wired inside it. */
export function takeCoverOff(doc: DiagramDoc, nodeId: string, palette: PaletteEntry[]): CoverOffResult | null {
	const opened = openBoard(nodeId, doc, palette);
	if (!opened) return null;
	const { nodes, wires, touched, addedBreakers, unratedBreakers, fittedMainSwitch } = opened;
	return {
		doc: rerouteAround({ ...doc, nodes, wires: assignCableTags(wires) }, [...touched], { adjustManual: true, rigidWhenBothChanged: false }),
		addedBreakers,
		unratedBreakers,
		...(fittedMainSwitch === undefined ? {} : { fittedMainSwitch })
	};
}

export const removeCover = (doc: DiagramDoc, nodeId: string, palette: PaletteEntry[]): DiagramDoc | null => takeCoverOff(doc, nodeId, palette)?.doc ?? null;

/** Adds a board with its cover off, its devices mounted and wired, centred on a point. */
export function placeOpenBoard(doc: DiagramDoc, devices: BoardDevice[], center: Point, palette: PaletteEntry[]): { doc: DiagramDoc; boardId: string } | null {
	const entry = palette.find((candidate) => candidate.id === BOARD_COMPONENT_ID);
	if (!entry) return null;
	const placed = createNode(entry, center);
	const board = { ...placed, data: { ...placed.data, consumerUnitDevices: devices } };
	const opened = openBoard(board.id, { nodes: [...doc.nodes, board], wires: doc.wires }, palette);
	const panel = opened?.nodes.find((node) => node.id === board.id);
	if (!opened || !panel) return null;
	const dx = snapToGrid(center.x - panel.width / 2) - panel.x;
	const dy = snapToGrid(center.y - panel.height / 2) - panel.y;
	const nodes = opened.nodes.map((node) => (node.id === panel.id || node.data['attachedToId'] === panel.id ? { ...node, x: node.x + dx, y: node.y + dy } : node));
	return { doc: rerouteAround({ ...doc, nodes, wires: assignCableTags(opened.wires) }, [...opened.touched], { rigidWhenBothChanged: false }), boardId: board.id };
}

// Cover on --------------------------------------------------------------------

const DEVICE_OF_COMPONENT: Record<string, BoardDeviceType> = {
	'ac-din-main-switch': 'isolator',
	spd: 'spd',
	rcd: 'rcd',
	'rcd-4p': 'rcd',
	rcbo: 'rcbo',
	'afdd-rcbo': 'rcbo',
	'ac-mcb': 'mcb',
	'ac-mcb-double': 'mcb',
	'ac-mcb-double-split': 'mcb',
	'ac-mcb-3p': 'mcb',
	'ac-mcb-4p': 'mcb',
	afdd: 'mcb',
	'afdd-mcb': 'mcb'
};

function deviceFromModule(module: DiagramNode): BoardDevice | null {
	const type = DEVICE_OF_COMPONENT[module.componentId];
	if (!type) return null;
	const value = (id: string): string | undefined => module.modelProperties?.find((property) => property.id === id)?.value?.toString().trim() || undefined;
	const defined = <T extends object>(fields: T): T => Object.fromEntries(Object.entries(fields).filter(([, field]) => field !== undefined)) as T;
	const id = uuid();
	const label = String(module.data['circuitLabel'] ?? '');
	switch (type) {
		case 'isolator':
			return defined({ id, type, label, ratedCurrent: value('max-rating'), poles: value('poles') ?? 'Double' });
		case 'spd':
			return defined({ id, type, label, spdType: value('type') });
		case 'rcd':
			return defined({ id, type, label, ratedCurrent: value('rated-current'), residualCurrent: value('residual-current'), poles: value('poles'), rcdType: value('type') });
		case 'rcbo':
			return defined({ id, type, label, ratedCurrent: value('rated-current'), tripCurve: value('trip-curve'), residualCurrent: value('residual-current'), rcdType: value('type') });
		default:
			return defined({ id, type, label, ratedCurrent: value('rated-current'), tripCurve: value('trip-curve'), poles: value('poles') });
	}
}

interface ListedModule {
	module: DiagramNode;
	device: BoardDevice;
}

/** RCDs that get a way of their own on the block, and one that can't because it also feeds breakers. */
function residualWays(panel: DiagramNode, listed: ListedModule[], scene: Scene): { own: Set<string>; both?: { rcd: string; load: string } } {
	const combs = new Set(scene.nodes.filter((node) => jointRole(node) === 'comb' && node.data['attachedToId'] === panel.id).map((node) => node.id));
	const block = new Set([panel.id, ...listed.map(({ module }) => module.id), ...combs]);
	const unlisted = new Set(scene.nodes.filter((node) => isOnRail(node, panel) && !block.has(node.id)).map((node) => node.id));
	const moduleIds = (matches: (device: BoardDevice) => boolean) => new Set(listed.filter(({ device }) => matches(device)).map(({ module }) => module.id));
	const breakers = moduleIds((device) => device.type === 'mcb' || device.type === 'rcbo');
	const residual = moduleIds((device) => device.type === 'rcd');
	const portAt = (nodeId: string, portId: string) => scene.nodes.find((node) => node.id === nodeId)?.ports.find((port) => port.id === portId);
	const leaving = scene.wires.flatMap((wire) => {
		const [nodeId, portId, far] =
			block.has(wire.sourceNodeId) && !block.has(wire.targetNodeId)
				? [wire.sourceNodeId, wire.sourcePortId, wire.targetNodeId]
				: block.has(wire.targetNodeId) && !block.has(wire.sourceNodeId)
					? [wire.targetNodeId, wire.targetPortId, wire.sourceNodeId]
					: [];
		return nodeId && portId && far && nodeId !== panel.id && portAt(nodeId, portId)?.role === 'out' ? [{ nodeId, far }] : [];
	});
	const breakerLoads = new Set(leaving.filter(({ nodeId }) => breakers.has(nodeId)).map(({ far }) => far));
	const direct = new Map(leaving.filter(({ nodeId, far }) => residual.has(nodeId) && !unlisted.has(far) && !breakerLoads.has(far)).map(({ nodeId, far }) => [nodeId, far]));
	const within = scene.wires.filter((wire) => block.has(wire.sourceNodeId) && block.has(wire.targetNodeId));
	const linesFrom = (nodeId: string, outOnly: boolean): string[] =>
		within.flatMap((wire) => {
			const [portId, other] = wire.sourceNodeId === nodeId ? [wire.sourcePortId, wire.targetNodeId] : wire.targetNodeId === nodeId ? [wire.targetPortId, wire.sourceNodeId] : [];
			const port = portId ? portAt(nodeId, portId) : undefined;
			return port && other && LINE_TYPES.has(port.type) && (!outOnly || port.role === 'out') ? [other] : [];
		});
	const feedsBreakers = new Set([...residual].filter((id) => linesFrom(id, true).some((other) => breakers.has(other) || (combs.has(other) && linesFrom(other, false).some((next) => breakers.has(next))))));
	const conflict = [...direct].find(([id]) => feedsBreakers.has(id));
	return {
		own: new Set([...residual].filter((id) => direct.has(id) || (breakers.size > 0 && !feedsBreakers.has(id)))),
		...(conflict ? { both: { rcd: conflict[0], load: conflict[1] } } : {})
	};
}

export interface CoverOnResult {
	doc: DiagramDoc;
	/** Modules with no place on a list, left beside the board. */
	dropped: number;
	refused?: string;
}

const NEUTRAL_BAR_WAY = -4;
const EARTH_BAR_WAY = -2;
const UNFUSED = -3;
const SUPPLY = -1;
const WAY_TYPES = ['L', 'N', 'PE'];

export function putCoverOn(doc: DiagramDoc, nodeId: string, palette: PaletteEntry[]): CoverOnResult | null {
	const panel = doc.nodes.find((node) => node.id === nodeId);
	const entries = new Map(palette.map((entry) => [entry.id, entry]));
	const entry = entries.get(BOARD_COMPONENT_ID);
	if (!panel || panel.componentId !== PANEL_ID || !entry) return null;
	const modules = modulesOn(panel, doc.nodes);
	const combs = doc.nodes.filter((node) => jointRole(node) === 'comb' && node.data['attachedToId'] === nodeId);
	const listed: ListedModule[] = [];
	const unlisted = new Set<string>();
	for (const module of modules) {
		const device = deviceFromModule(module);
		if (device) listed.push({ module, device });
		else unlisted.add(module.id);
	}
	const dropped = unlisted.size;
	const refuse = (refused: string): CoverOnResult => ({ doc, dropped, refused });
	const nameOf = (id: string): string => doc.nodes.find((node) => node.id === id)?.label || 'a part';
	const mainSwitches = listed.filter(({ device }) => device.type === 'isolator').length;
	if (mainSwitches > 1) return refuse(`${ONE_MAIN_SWITCH} This one has ${mainSwitches}: remove all but one first.`);
	const block = new Set([nodeId, ...modules.filter((module) => !unlisted.has(module.id)).map((module) => module.id), ...combs.map((comb) => comb.id)]);
	const crossing = doc.wires.filter((wire) => block.has(wire.sourceNodeId) !== block.has(wire.targetNodeId));
	const insideEnd = (wire: DiagramWire) => (block.has(wire.sourceNodeId) ? { nodeId: wire.sourceNodeId, portId: wire.sourcePortId, far: wire.targetNodeId } : { nodeId: wire.targetNodeId, portId: wire.targetPortId, far: wire.sourceNodeId });
	const portAt = (id: string, portId: string) => doc.nodes.find((node) => node.id === id)?.ports.find((port) => port.id === portId);
	const { own, both } = residualWays(panel, listed, doc);
	if (both) return refuse(`The ${nameOf(both.rcd)} feeds ${nameOf(both.load)} directly as well as breakers, and on the block an RCD with its own terminals feeds none. Feed ${nameOf(both.load)} from a breaker first.`);
	for (const item of listed) {
		if (own.has(item.module.id)) item.device = { ...item.device, ownWay: true };
	}
	const devices = listed.map(({ device }) => device);
	const ways = wayDevices(devices).map((device) => listed.find((item) => item.device === device) as ListedModule);
	const wayOfModule = new Map(ways.map((item, index) => [item.module.id, index]));
	const wayOfFar = new Map<string, number>();
	const fedFromInside = new Set<string>();
	for (const wire of crossing) {
		const end = insideEnd(wire);
		const way = wayOfModule.get(end.nodeId);
		const role = portAt(end.nodeId, end.portId)?.role;
		if (way !== undefined && role === 'out' && !wayOfFar.has(end.far)) wayOfFar.set(end.far, way);
		if (end.nodeId !== nodeId && role !== 'out' && !unlisted.has(end.far)) fedFromInside.add(end.far);
	}
	const landings = crossing.map((wire) => {
		const end = insideEnd(wire);
		const port = portAt(end.nodeId, end.portId);
		const type = port?.type ?? 'L';
		const way = wayOfModule.get(end.nodeId);
		if (way !== undefined && port?.role === 'out') return { wire, end, way, type };
		if (end.nodeId === nodeId || port?.role === 'out') {
			const sameLoad = wayOfFar.get(end.far);
			if (sameLoad !== undefined) return { wire, end, way: sameLoad, type };
			if (end.nodeId === nodeId && !fedFromInside.has(end.far)) {
				if (type === 'PE') return { wire, end, way: EARTH_BAR_WAY, type: 'GND' };
				if (type === 'N') return { wire, end, way: NEUTRAL_BAR_WAY, type };
			}
			if (port?.role === 'out' && !unlisted.has(end.far)) return { wire, end, way: UNFUSED, type };
		}
		return { wire, end, way: SUPPLY, type };
	});
	const unfused = landings.find((landing) => landing.way === UNFUSED);
	if (unfused) return refuse(`The ${nameOf(unfused.end.nodeId)} feeds ${nameOf(unfused.end.far)} with no breaker or RCD between them, and the block has no terminal for a circuit without one. Feed it from a breaker or an RCD first.`);

	const terminals = new Map<string, CatalogPort>();
	const earth: CatalogPort = { id: uuid(), type: 'GND', side: 'top', offset: GROUND_OFFSET };
	terminals.set(`${EARTH_BAR_WAY}:GND`, earth);
	const neutral: CatalogPort | null = landings.some((landing) => landing.way === NEUTRAL_BAR_WAY) ? { id: uuid(), type: 'N', side: 'top', offset: GROUND_OFFSET - 0.1 } : null;
	if (neutral) terminals.set(`${NEUTRAL_BAR_WAY}:N`, neutral);
	type LoosePort = Omit<CatalogPort, 'offset'> & { offset?: number };
	const typesOn = (way: number): string[] => [...WAY_TYPES, ...new Set(landings.filter((landing) => landing.way === way && !WAY_TYPES.includes(landing.type)).map((landing) => landing.type))];
	const makeTerminals = (way: number): LoosePort[] =>
		typesOn(way).map((type) => {
			const port: LoosePort = way < 0 ? { id: uuid(), type, role: 'in', side: 'top' } : { id: uuid(), type, role: 'out', ordinal: way + 1, side: 'bottom' };
			terminals.set(`${way}:${type}`, port as CatalogPort);
			return port;
		});
	const wayPorts = ways.map((item, index) => makeTerminals(index).map((port) => ({ ...port, marking: wayMarking(item.device, index, port.type) })));
	const rails = railsOf(panel);
	const blockData = { ...entry.data };
	const width = blockWidth(devices, blockData, Math.max(1, Math.floor((rails[0]?.width ?? 0) / SLOT_PITCH)) * rails.length);
	const sides = waySides(wayPorts, width);
	const loose: LoosePort[] = [...makeTerminals(SUPPLY), ...wayPorts.flatMap((group, way) => group.map((port) => ({ ...port, side: sides[way] as CatalogPort['side'] }))), earth, ...(neutral ? [neutral] : [])];
	const height = blockHeight(loose, blockData);
	const sized: DiagramNode = { ...createNode(entry, { x: 0, y: 0 }), id: nodeId, x: panel.x, y: panel.y, width, height, label: carriedLabel(panel, entries, BOARD_COMPONENT_ID), data: { ...blockData, consumerUnitDevices: devices } };
	const board: DiagramNode = { ...sized, ports: placeBoardPorts(sized, loose) };
	const touched = new Set([nodeId]);
	const moved = new Map(
		landings.map(({ wire, end, way, type }) => {
			const terminal = terminals.get(`${way}:${type}`) as CatalogPort;
			touched.add(end.far);
			return [wire.id, moveEnd(wire, end.nodeId, end.portId, { nodeId, portId: terminal.id })];
		})
	);
	const released = (node: DiagramNode): DiagramNode => {
		if (!unlisted.has(node.id)) return node;
		const { attachedToId: _attachedToId, ...data } = node.data;
		return { ...node, data };
	};
	const nodes = [...doc.nodes.filter((node) => !block.has(node.id)).map(released), board];
	const wires = doc.wires.filter((wire) => !(block.has(wire.sourceNodeId) && block.has(wire.targetNodeId))).map((wire) => moved.get(wire.id) ?? wire);
	return { doc: rerouteAround({ ...doc, nodes, wires: assignCableTags(wires) }, [...touched], { adjustManual: true, rigidWhenBothChanged: false }), dropped };
}

// An open board's list and bars --------------------

export interface OpenBoardDevice {
	device: BoardDevice;
	module: DiagramNode;
}

/** The modules a device list can describe, in rail order, each with the module's id as its device id. */
export function openBoardDevices(panel: DiagramNode, doc: DiagramDoc): OpenBoardDevice[] {
	const listed = modulesOn(panel, doc.nodes).flatMap((module) => {
		const device = deviceFromModule(module);
		return device ? [{ module, device: { ...device, id: module.id } }] : [];
	});
	const { own } = residualWays(panel, listed, { nodes: doc.nodes, wires: doc.wires });
	return listed.map((item) => (own.has(item.module.id) ? { ...item, device: { ...item.device, ownWay: true } } : item));
}

/** Everything clipped to the board's rail, in rail order. */
export const modulesOnBoard = (panel: DiagramNode, doc: DiagramDoc): DiagramNode[] => modulesOn(panel, doc.nodes);

/** Writes a change from the list onto the module: its figures and its circuit name. */
export function updateOpenBoardDevice(doc: DiagramDoc, moduleId: string, change: Partial<BoardDevice>): DiagramDoc {
	const module = doc.nodes.find((node) => node.id === moduleId);
	if (!module) return doc;
	const values: [string, string | undefined][] = [
		[module.componentId === MAIN_SWITCH_ID ? 'max-rating' : 'rated-current', change.ratedCurrent],
		['trip-curve', change.tripCurve],
		['residual-current', change.residualCurrent],
		['type', change.rcdType ?? change.spdType],
		['poles', change.poles]
	];
	const wanted = new Map(values.filter((entry): entry is [string, string] => entry[1] !== undefined));
	const modelProperties = module.modelProperties?.map((property) => {
		const value = wanted.get(propertyBase(property.id));
		return value === undefined ? property : { ...property, value };
	});
	const data = change.label === undefined ? module.data : { ...module.data, circuitLabel: change.label };
	return {
		...doc,
		nodes: doc.nodes.map((node) => (node.id === moduleId ? { ...node, data, ...(modelProperties ? { modelProperties } : {}) } : node))
	};
}

/** Adds a module after the last one on the rail, moving to the next row or widening the board if it has to. */
export function addOpenBoardModule(doc: DiagramDoc, panelId: string, type: BoardDeviceType, palette: PaletteEntry[]): DiagramDoc | null {
	const panel = doc.nodes.find((node) => node.id === panelId);
	if (panel?.componentId !== PANEL_ID) return null;
	const module = moduleFor(newBoardDevice(type), new Map(palette.map((entry) => [entry.id, entry])));
	if (!module) return null;
	const slots = Math.max(1, Math.round(module.width / SLOT_PITCH));
	const rails = railsOf(panel);
	const onRail = modulesOn(panel, doc.nodes);
	const ends = rails.map((_, row) => onRail.filter((candidate) => railRow(candidate, panel) === row).reduce((end, candidate) => Math.max(end, railSpan(candidate, panel).start + railSpan(candidate, panel).need), 0));
	let row = ends.reduce((last, end, index) => (end > 0 ? index : last), 0);
	const capacity = Math.max(1, Math.floor((rails[0] as (typeof rails)[number]).width / SLOT_PITCH));
	if ((ends[row] as number) + slots > capacity && row + 1 < ends.length) row += 1;
	const start = ends[row] as number;
	const over = start + slots - capacity;
	const host = over > 0 ? syncPanelTerminals({ ...panel, width: panel.width + over * SLOT_PITCH }, doc.wires) : panel;
	const strip = rail(host, row);
	const placed: DiagramNode = { ...module, x: strip.x + start * SLOT_PITCH, y: strip.centreY - module.height / 2, data: { ...module.data, attachedToId: panel.id } };
	return { ...doc, nodes: [...doc.nodes.map((node) => (node.id === panel.id ? host : node)), placed] };
}

/** Neutral or earth bars with something wired to them can't be taken away. */
export function barsAreWired(panel: DiagramNode, wires: DiagramWire[]): boolean {
	const onBars = new Set(panel.ports.filter((port) => port.local && (port.type === 'N' || port.type === 'PE')).map((port) => port.id));
	return wires.some((wire) => (wire.sourceNodeId === panel.id && onBars.has(wire.sourcePortId)) || (wire.targetNodeId === panel.id && onBars.has(wire.targetPortId)));
}

/** Moves a board's neutral and earth bars, and everything on its rails with them. */
export function setBoardBars(doc: DiagramDoc, panelId: string, position: BarPosition): DiagramDoc | null {
	const panel = doc.nodes.find((node) => node.id === panelId);
	if (panel?.componentId !== PANEL_ID || barPosition(panel.data) === position || (position === 'none' && barsAreWired(panel, doc.wires))) return null;
	const { barPosition: _old, ...data } = panel.data;
	const next = syncPanelTerminals({ ...panel, height: railsOf(panel).length * rowHeight(position), data: position === 'bottom' ? data : { ...data, barPosition: position } }, doc.wires);
	const nodes = doc.nodes.map((node) => {
		if (node.id === panelId) return next;
		if (node.data['attachedToId'] !== panelId) return node;
		const row = railRow(node, panel);
		const shift = rail(next, row).y - rail(panel, row).y;
		return shift ? { ...node, y: node.y + shift } : node;
	});
	return rerouteAuto({ ...doc, nodes });
}

// A DIN rail's list -----------------------------------------

const ratingText = (value: unknown): string | null => {
	const text = String(value ?? '').replace(/\s+/g, '');
	return /^\d/.test(text) ? text : null;
};

/** The loads a module's out ports reach, through any junctions, leaving out its own board. */
function loadsFedBy(module: DiagramNode, host: DiagramNode, doc: DiagramDoc): DiagramNode[] {
	const skip = new Set([module.id, host.id, ...doc.nodes.filter((node) => node.data['attachedToId'] === host.id).map((node) => node.id)]);
	const out = new Set(module.ports.filter((port) => port.role === 'out').map((port) => port.id));
	const wiresAt = (id: string) => doc.wires.filter((wire) => wire.sourceNodeId === id || wire.targetNodeId === id);
	const far = (wire: DiagramWire, id: string): string => (wire.sourceNodeId === id ? wire.targetNodeId : wire.sourceNodeId);
	let reach = wiresAt(module.id)
		.filter((wire) => out.has(wire.sourceNodeId === module.id ? wire.sourcePortId : wire.targetPortId))
		.map((wire) => far(wire, module.id));
	const found: DiagramNode[] = [];
	while (reach.length > 0) {
		const next: string[] = [];
		for (const id of reach) {
			if (skip.has(id)) continue;
			skip.add(id);
			const node = doc.nodes.find((candidate) => candidate.id === id);
			if (!node) continue;
			if ((componentCapabilities(node.componentId) as { isWireJunction?: boolean }).isWireJunction) next.push(...wiresAt(id).map((wire) => far(wire, id)));
			else found.push(node);
		}
		reach = next;
	}
	return found;
}

export interface RailModuleInfo {
	circuit: string;
	way: string;
	feeds: string | null;
	rating: string | null;
}

/** What a module on a rail is for: its way number, what it feeds and its rating. */
export function railModuleInfo(module: DiagramNode, host: DiagramNode, doc: DiagramDoc): RailModuleInfo | null {
	if (jointRole(module) !== 'din-device') return null;
	const { start, need } = railSpan(module, host);
	const way = need > 1 ? `${start + 1}–${start + need}` : `${start + 1}`;
	const names = [...new Set(loadsFedBy(module, host, doc).map((node) => node.label.replace(/\s+/g, ' ').trim()).filter(Boolean))];
	const feeds = names.length > 0 ? names.join(', ') : null;
	const value = (id: string) => module.modelProperties?.find((property) => propertyBase(property.id) === id)?.value;
	const rating = ratingText(value('rated-current')) ?? ratingText(value('max-rating'));
	const circuit = String(module.data['circuitLabel'] ?? '').trim();
	return { circuit: circuit || feeds || way, way, feeds, rating };
}

/** A DIN rail's own modules, left to right, for its list. */
export function modulesOnRail(host: DiagramNode, doc: DiagramDoc): DiagramNode[] {
	return doc.nodes.filter((node) => node.data['attachedToId'] === host.id && jointRole(node) === 'din-device').sort((a, b) => a.x - b.x);
}
