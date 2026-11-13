import { componentTables, type CatalogPort, type ComponentLibrary, type ModelProperty, type PaletteEntry, type PortSide } from '@/modules/catalog';
import { configDimensions, factorPairs } from '@/modules/calculators/logic/series-parallel';
import { placeBoardPorts } from '@/modules/diagram/board';
import { seatPosition } from '@/modules/diagram/joint-faces';
import { createNode, withModel } from '@/modules/diagram/operations';
import { canConnectPortTypes } from '@/modules/diagram/ports';
import type { DiagramNode, DiagramWire } from '@/modules/diagram/types';
import { buildArray, buildBank, isBuildError, type BuilderOrientation, type BuiltGroup, type CombineMode } from './builders';
import type { DesignPlan, PlanArray, PlanEndpoint, PlanLoad } from './plan';
import { PortAllocator } from './port-allocator';

export interface PartsCatalog {
	palette: Map<string, PaletteEntry>;
	libraries: Map<string, ComponentLibrary>;
}

export interface MaterialisedSystem {
	nodes: DiagramNode[];
	wires: DiagramWire[];
	/** Each plan instance's main node. */
	ids: Record<string, string>;
	/** Each plan instance's nodes. Banks and arrays have several. */
	groups: Record<string, string[]>;
}

const UPSTREAM_ROLES = new Set([
	'alternator',
	'starterBattery',
	'dcdcInFuse',
	'dcdc',
	'dcdcOutFuse',
	'array',
	'pvBreaker',
	'mppt',
	'mpptBreaker',
	'shoreSource',
	'shoreInlet',
	'shoreConsumerUnit',
	'acdc',
	'acdcFuse'
]);
// Turns an alternator so its terminals face the rest of the system.
const ROLE_ORIENTATION: Record<string, Record<string, unknown>> = { alternator: { rotation: 90, flipVertical: true } };
const MINTABLE_ROLES = new Set(['acConsumerUnit', 'shoreConsumerUnit']);
const STUDDED_ROLES = new Set(['groundAc', 'groundDc']);
const DISTRIBUTOR_ROLES = new Set(['distributorFeed', 'distributor']);
const ENCLOSED_ROLES = new Set(['pvBreaker']);
const ENCLOSURE_ID = 'din-rail-enclosure';

export const AC_POWER_PORTS = ['L', 'N', 'PE'];
const DC_POWER_PORTS = ['DC-', 'DC+'];
export const OPPOSITE_SIDE: Record<PortSide, PortSide> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

interface Terminal {
	node: DiagramNode;
	port: CatalogPort;
}

class NodeFactory {
	private count = 0;

	constructor(private readonly catalog: PartsCatalog) {}

	// Ids sort in the order they were made: the engine and bundling break ties by id.
	nextId(): string {
		this.count += 1;
		return `node-${String(this.count).padStart(4, '0')}`;
	}

	/** Palette parts already carry their default model, so only a named model needs applying. */
	create(componentId: string, modelId?: string, label?: string): DiagramNode {
		const entry = this.catalog.palette.get(componentId);
		if (!entry) throw new Error(`The catalogue has no "${componentId}".`);
		let node: DiagramNode = { ...createNode(entry, { x: 0, y: 0 }), id: this.nextId() };
		if (modelId && modelId !== entry.modelId) {
			const model = this.catalog.libraries.get(componentId)?.models.find((candidate) => candidate.id === modelId);
			if (!model) throw new Error(`The catalogue has no model "${modelId}" for "${componentId}".`);
			node = withModel(node, model);
		}
		return label ? { ...node, label } : node;
	}
}

class WireFactory {
	private count = 0;
	readonly wires: DiagramWire[] = [];

	push(wire: DiagramWire): void {
		this.count += 1;
		this.wires.push({ ...wire, id: `wire-${String(this.count).padStart(4, '0')}` });
	}

	add(a: Terminal, b: Terminal, extra: Partial<DiagramWire> = {}): void {
		this.count += 1;
		this.wires.push({
			id: `wire-${String(this.count).padStart(4, '0')}`,
			sourceNodeId: a.node.id,
			sourcePortId: a.port.id,
			targetNodeId: b.node.id,
			targetPortId: b.port.id,
			midpoints: [],
			routingMode: 'auto',
			...extra
		});
	}
}

function terminal(node: DiagramNode, type: string): Terminal {
	const port = node.ports.find((candidate) => candidate.type === type);
	if (!port) throw new Error(`${node.label} has no ${type} terminal.`);
	return { node, port };
}

interface Unit {
	nodes: DiagramNode[];
	primary: string;
	takeoff: { pos: Terminal; neg: Terminal };
}

/** A built group with ids in the factories' own sequence, so they still sort in the order they were made. */
function adopt(built: BuiltGroup, factory: NodeFactory, wires: WireFactory, primaryId: string): Unit {
	if (!built.takeoff) throw new Error('The builder returned no take-off terminals.');
	const ids = new Map(built.nodes.map((node) => [node.id, factory.nextId()]));
	const nodes = built.nodes.map((node) => ({ ...node, id: ids.get(node.id) as string }));
	for (const wire of built.wires) {
		wires.push({ ...wire, sourceNodeId: ids.get(wire.sourceNodeId) ?? wire.sourceNodeId, targetNodeId: ids.get(wire.targetNodeId) ?? wire.targetNodeId });
	}
	const terminalOf = (ref: { nodeId: string; portId: string }): Terminal => {
		const node = nodes.find((candidate) => candidate.id === ids.get(ref.nodeId));
		const port = node?.ports.find((candidate) => candidate.id === ref.portId);
		if (!node || !port) throw new Error('The builder returned a take-off terminal that does not exist.');
		return { node, port };
	};
	return { nodes, primary: ids.get(primaryId) as string, takeoff: { pos: terminalOf(built.takeoff.pos), neg: terminalOf(built.takeoff.neg) } };
}

function singleUnit(factory: NodeFactory, componentId: string, modelId: string | undefined, posType: string, negType: string): Unit {
	const node = factory.create(componentId, modelId);
	return { nodes: [node], primary: node.id, takeoff: { pos: terminal(node, posType), neg: terminal(node, negType) } };
}

/** How this many units arrange in strings of `series`, or null when they don't divide. */
function gridOf(count: number, series: number, orientation: BuilderOrientation): { rows: number; cols: number } | null {
	const config = factorPairs(count).find((pair) => pair.series === series);
	if (!config) return null;
	const upright = configDimensions(config);
	return orientation === 'horizontal' ? { rows: upright.cols, cols: upright.rows } : upright;
}

function buildPlanBank(plan: DesignPlan, catalog: PartsCatalog, factory: NodeFactory, wires: WireFactory): Unit {
	const { bank } = plan;
	const count = plan.distributor && plan.distributor.strings > 1 ? bank.series : bank.count;
	if (count === 1) return singleUnit(factory, bank.componentId, bank.modelId, 'DC+', 'DC-');
	const grid = gridOf(count, bank.series, 'vertical');
	if (!grid) throw new Error(`${count} batteries cannot be wired ${bank.series} in series.`);
	const entry = catalog.palette.get(bank.componentId);
	if (!entry) throw new Error(`The catalogue has no "${bank.componentId}".`);
	const built = buildBank({ entry, modelId: bank.modelId, count, series: bank.series, ...grid, parallelMode: 'daisy-chain', orientation: 'vertical', anchor: { x: 0, y: 0 } }, catalog);
	if (isBuildError(built)) throw new Error(built.error);
	return adopt(built, factory, wires, built.batteryNodeIds[0] as string);
}

function buildPlanArray(array: PlanArray, inputs: number, catalog: PartsCatalog, factory: NodeFactory, wires: WireFactory): Unit {
	const count = array.count / inputs;
	if (count === 1) return singleUnit(factory, array.componentId, array.modelId, 'PV+', 'PV-');
	const grid = gridOf(count, array.series, 'horizontal');
	if (!grid) throw new Error(`${count} panels cannot be wired ${array.series} in series.`);
	const entry = catalog.palette.get(array.componentId);
	if (!entry) throw new Error(`The catalogue has no "${array.componentId}".`);
	const built = buildArray({ entry, modelId: array.modelId, count, series: array.series, ...grid, combineMode: array.combine as CombineMode, fuseStrings: !!array.stringFuses, orientation: 'horizontal', anchor: { x: 0, y: 0 } }, catalog);
	if (isBuildError(built)) throw new Error(built.error);
	return adopt(built, factory, wires, built.panelNodeIds[0] as string);
}

const CUSTOM_LOAD = 'custom-component';
const NAMED_LOADS = new Set(['custom-dc', 'custom-ac']);
const LOAD_PROPERTIES: Record<string, { name: string; unit: string }> = {
	'ac-input-voltage': { name: 'AC Input Voltage', unit: 'V' },
	'dc-input-voltage': { name: 'DC Input Voltage', unit: 'V' },
	'rated-power': { name: 'Rated Power', unit: 'W' },
	'rated-current': { name: 'Rated Current', unit: 'A' }
};

/** A figure the design asked for, marked as set by hand so nothing derives over it. */
function withFigure(properties: ModelProperty[], id: string, value: number): ModelProperty[] {
	const { name, unit } = LOAD_PROPERTIES[id] as { name: string; unit: string };
	const rounded = Math.round(value * 100) / 100;
	const shown = `${rounded} ${unit}`;
	const existing = properties.find((property) => property.id === id);
	if (!existing) return [...properties, { id, name, value: shown, visible: true, userEdited: true }];
	if (Number.parseFloat(existing.value) === rounded) return properties;
	return properties.map((property) => (property === existing ? { ...property, value: shown, userEdited: true, isDefault: false } : property));
}

function withLoadRating(node: DiagramNode, load: PlanLoad, plan: DesignPlan): DiagramNode {
	if (load.watts === undefined) return node;
	let properties = node.modelProperties ?? [];
	if (load.componentId === CUSTOM_LOAD) {
		properties = load.circuit === 'ac' ? withFigure(properties, 'ac-input-voltage', plan.spec.acVoltage) : withFigure(properties, 'dc-input-voltage', plan.spec.loadVoltage);
	}
	properties = withFigure(properties, 'rated-power', load.watts);
	properties = withFigure(properties, 'rated-current', load.currentA);
	return { ...node, modelProperties: properties };
}

/** A load with no part of its own: a named box with the terminals of what it was classified as. */
function customLoadNode(factory: NodeFactory, load: PlanLoad): DiagramNode {
	const node = factory.create(CUSTOM_LOAD, undefined, load.label);
	const layout = (componentTables.archetypePorts as Record<string, { side: PortSide; type: string; role?: string }[]>)[load.archetype ?? ''] ?? [];
	const ports = layout.map((port, index): CatalogPort => {
		const onSide = layout.filter((other) => other.side === port.side);
		return { id: `p${index}`, type: port.type, side: port.side, offset: (onSide.indexOf(port) + 1) / (onSide.length + 1), ...(port.role ? { role: port.role } : {}) };
	});
	return { ...node, ports, data: { ...node.data, ...(load.archetype ? { classifiedArchetype: load.archetype } : {}) } };
}

/**
 * Turns a load's power ports to face the way feeding it, so its wires don't cross over it.
 * A connector follows the side it's on, so a moved port goes back to what that side has.
 */
export function faceSupply(node: DiagramNode, kinds: string[], side: PortSide): void {
	const power = node.ports.filter((port) => kinds.includes(port.type));
	if (power.length === 0) return;
	const rank = (port: CatalogPort): number => kinds.indexOf(port.type);
	const ordered = [...power].sort((a, b) => rank(a) - rank(b));
	let next = 0;
	const reordered = node.ports.map((port) => {
		if (!kinds.includes(port.type)) return port;
		const { offset: _offset, termination: _termination, ...moved } = ordered[next] as CatalogPort;
		next += 1;
		return { ...moved, side };
	});
	node.ports = placeBoardPorts(node, reordered);
}

/** Builds the components and wires of a design plan. */
export function materialisePlan(plan: DesignPlan, catalog: PartsCatalog): MaterialisedSystem {
	const factory = new NodeFactory(catalog);
	const wires = new WireFactory();
	const nodes: DiagramNode[] = [];
	const single = new Map<string, DiagramNode>();
	const takeoffs = new Map<string, Unit['takeoff']>();
	const ids: Record<string, string> = {};
	const groups: Record<string, string[]> = {};
	const loads = new Map(plan.loads.map((load) => [load.instanceId, load]));
	const roles = new Map(plan.netlist.instances.map((instance) => [instance.id, instance.role]));

	for (const instance of plan.netlist.instances) {
		if (instance.role === 'bank' || instance.role === 'array') {
			let unit: Unit;
			if (instance.role === 'bank') {
				unit = buildPlanBank(plan, catalog, factory, wires);
			} else {
				if (!plan.solar) throw new Error('The plan names an array but has no solar block.');
				unit = buildPlanArray(plan.solar.array, plan.solar.onInverter?.inputs ?? 1, catalog, factory, wires);
			}
			// A bank's or array's parts are named after what they are, whatever they were built as.
			for (const member of unit.nodes) member.label = catalog.palette.get(member.componentId)?.label ?? member.label;
			nodes.push(...unit.nodes);
			takeoffs.set(instance.id, unit.takeoff);
			ids[instance.id] = unit.primary;
			groups[instance.id] = unit.nodes.map((node) => node.id);
			continue;
		}
		const load = loads.get(instance.id);
		// A calculator's named loads keep their names on its Custom DC and AC parts.
		const label = load && NAMED_LOADS.has(load.componentId) ? load.label : undefined;
		let node = load?.componentId === CUSTOM_LOAD ? customLoadNode(factory, load) : factory.create(instance.componentId, instance.modelId, label);
		const orientation = ROLE_ORIENTATION[instance.role];
		if (orientation) node = { ...node, data: { ...node.data, ...orientation } };
		if (load) node = withLoadRating(node, load, plan);
		nodes.push(node);
		single.set(instance.id, node);
		ids[instance.id] = node.id;
		groups[instance.id] = [node.id];
	}

	const instanceNodeIds = (wanted: Set<string>): Set<string> =>
		new Set(plan.netlist.instances.filter((instance) => wanted.has(instance.role)).map((instance) => ids[instance.id] as string));

	const wayCounts = new Map<string, number>();
	for (const { from, to } of plan.netlist.edges) {
		for (const end of [from, to]) {
			const nodeId = single.get(end.node)?.id;
			if (nodeId && end.port.hint === 'way') wayCounts.set(nodeId, Math.max(wayCounts.get(nodeId) ?? 0, end.port.slot ?? 1));
		}
	}
	const allocator = new PortAllocator(instanceNodeIds(MINTABLE_ROLES), instanceNodeIds(STUDDED_ROLES), wayCounts);

	const faceOf = (node: DiagramNode, side: PortSide, type: string): CatalogPort | undefined =>
		node.ports.find((port) => port.side === side && port.type === type);

	const resolveEnd = (end: PlanEndpoint, other: PlanEndpoint): Terminal | undefined => {
		const takeoff = takeoffs.get(end.node);
		if (takeoff) return end.port.type === 'PV+' || end.port.type === 'DC+' ? takeoff.pos : takeoff.neg;
		const node = single.get(end.node);
		if (!node) return undefined;
		if (end.port.hint === 'bus') {
			const port = faceOf(node, 'left', end.port.type);
			return port ? { node, port } : undefined;
		}
		const role = roles.get(end.node);
		const isBusbar = role === 'busPos' || role === 'busNeg';
		const otherRole = roles.get(other.node);
		const preferredSide: PortSide | undefined = isBusbar ? (otherRole && UPSTREAM_ROLES.has(otherRole) ? 'top' : 'bottom') : undefined;
		const port = end.port.hint ? allocator.resolve(node, end.port, preferredSide) : allocator.any(node, end.port, preferredSide);
		return port ? { node, port } : undefined;
	};

	const facing = new Map<string, { side: PortSide; kinds: string[] }>();
	const noteLoadFacing = (end: PlanEndpoint, port: CatalogPort, other: PlanEndpoint): void => {
		const load = loads.get(other.node);
		if (!load || (end.port.hint !== 'way' && end.port.hint !== 'out')) return;
		if (port.type !== (load.circuit === 'ac' ? 'L' : 'DC+')) return;
		const loadId = ids[other.node];
		if (loadId) facing.set(loadId, { side: OPPOSITE_SIDE[port.side], kinds: load.circuit === 'ac' ? AC_POWER_PORTS : DC_POWER_PORTS });
	};

	const joints = [];
	for (const edge of plan.netlist.edges) {
		if (edge.joint) {
			joints.push(edge);
			continue;
		}
		const from = resolveEnd(edge.from, edge.to);
		const to = resolveEnd(edge.to, edge.from);
		if (!from || !to) {
			if (edge.optional) continue;
			const missing = from ? edge.to : edge.from;
			throw new Error(`No ${missing.port.type} port on ${missing.node} for the ${edge.net} connection.`);
		}
		if (!canConnectPortTypes(from.port.type, to.port.type)) {
			throw new Error(`The ${edge.net} connection (${from.port.type} to ${to.port.type}) breaks the connection rules.`);
		}
		allocator.use(from.port);
		allocator.use(to.port);
		noteLoadFacing(edge.from, from.port, edge.to);
		noteLoadFacing(edge.to, to.port, edge.from);
		wires.add(from, to);
	}

	for (const node of nodes) {
		const face = facing.get(node.id);
		if (face) faceSupply(node, face.kinds, face.side);
	}

	// Parts that bolt together, such as a Lynx power-in and distributor.
	const byId = new Map(nodes.map((node) => [node.id, node]));
	for (const joint of joints) {
		const left = byId.get(ids[joint.from.node] ?? '');
		const right = byId.get(ids[joint.to.node] ?? '');
		if (!left || !right) throw new Error(`${joint.to.node} does not bolt onto ${joint.from.node}.`);
		for (const type of ['DC+', 'DC-']) {
			const out = faceOf(left, 'right', type);
			const into = faceOf(right, 'left', type);
			if (out && into) wires.add({ node: left, port: out }, { node: right, port: into }, { connectionType: 'direct' });
		}
		// Bus modules seat by their terminals and overlap by their tabs, so they sit closer than side by side.
		const seat = seatPosition(right, 'left', left, 'right');
		if (seat) {
			right.x = seat.x;
			right.y = seat.y;
		}
	}

	const distributors = plan.netlist.instances.filter((instance) => DISTRIBUTOR_ROLES.has(instance.role)).map((instance) => ids[instance.id] as string);
	for (const instance of plan.netlist.instances) {
		if (DISTRIBUTOR_ROLES.has(instance.role)) groups[instance.id] = distributors;
	}

	// A PV breaker sits on a DIN rail in its own enclosure, and they move together.
	const enclosures: DiagramNode[] = [];
	for (const instance of plan.netlist.instances) {
		const device = ENCLOSED_ROLES.has(instance.role) ? byId.get(ids[instance.id] ?? '') : undefined;
		if (!device) continue;
		const box = factory.create(ENCLOSURE_ID);
		box.x = device.x;
		box.y = device.y;
		device.x = box.x + (box.width - device.width) / 2;
		device.y = box.y + (box.height - device.height) / 2;
		device.data = { ...device.data, attachedToId: box.id };
		enclosures.push(box);
		groups[instance.id] = [...(groups[instance.id] ?? []), box.id];
	}

	return { nodes: [...nodes, ...enclosures], wires: wires.wires, ids, groups };
}
