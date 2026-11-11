import { loadedComponentLibrary, type CatalogPort } from '@/modules/catalog';
import { withModel } from '@/modules/diagram/operations';
import type { DiagramDoc, DiagramNode, DiagramWire, Point } from '@/modules/diagram/types';
import { tables, type StandardId } from '@/modules/electrical';
import { getDiagramDefaults, sizingBuffers } from '@/modules/settings/store';
import breakerCatalogue from './breaker-catalogue.json';
import { preferredCableUnit, type CableSizing } from './guides';
import { getEngine } from './runtime';

const GRID = 5;
const MAX_SESSIONS = 8;
const FALLBACK_SYSTEM_VOLTAGE = 12;

/** The engine reads a wire's length in centimetres unless told otherwise. An unset unit means metres here. */
const LENGTH_UNIT = 'm';

// Lone surrogates in pasted labels make the Rust JSON parser reject the whole diagram.
const stripLoneSurrogates = (json: string): string =>
	json.replace(/\\u[dD][89abAB][0-9a-fA-F]{2}|\\u[dD][c-fC-F][0-9a-fA-F]{2}/g, '\\ufffd');

// Pictures can be megabytes, and the engine has no use for them.
function withoutImages(data: Record<string, unknown>): Record<string, unknown> {
	const { imageData: _imageData, customImage: _customImage, ...rest } = data;
	return rest;
}

export function toEngineNode(node: DiagramNode) {
	return {
		id: node.id,
		type: node.type,
		x: node.x,
		y: node.y,
		ports: node.ports.map((port, position) => ({
			id: port.id,
			type: port.type,
			...(port.role ? { role: port.role } : {}),
			...(port.ordinal !== undefined ? { ordinal: port.ordinal } : {}),
			...(port.marking ? { marking: port.marking } : {}),
			...(port.label ? { label: port.label } : {}),
			...(port.custom ? { custom: port.custom } : {}),
			placement: port.local ? { side: port.side, local: port.local } : { side: port.side, offset: port.offset },
			// Ports count along their own side, which the engine reads for lane order.
			index: node.ports.slice(0, position).filter((other) => other.side === port.side).length
		})),
		data: {
			...withoutImages(node.data),
			brand: node.brand,
			...(node.category ? { category: node.category } : {}),
			componentId: node.componentId,
			label: node.label,
			width: node.width,
			height: node.height,
			...(node.modelId ? { model: node.modelId } : {}),
			...(node.subtitle ? { modelName: node.subtitle, subtitle: node.subtitle } : {}),
			...(node.modelProperties ? { properties: node.modelProperties } : {})
		}
	};
}

function toEngineWire(wire: DiagramWire) {
	return {
		...wire,
		...(wire.wireLength !== undefined ? { wireLengthUnit: wire.wireLengthUnit ?? LENGTH_UNIT } : {}),
		...(wire.circuitRunLength !== undefined ? { circuitRunLengthUnit: wire.circuitRunLengthUnit ?? LENGTH_UNIT } : {})
	};
}

const serialized = new WeakMap<DiagramDoc, string>();

function serializeDiagram(doc: DiagramDoc): string {
	let json = serialized.get(doc);
	if (json === undefined) {
		json = stripLoneSurrogates(
			JSON.stringify({ nodes: doc.nodes.map(toEngineNode), wires: doc.wires.map(toEngineWire) })
		);
		serialized.set(doc, json);
	}
	return json;
}

const sessions = new WeakMap<DiagramDoc, number>();
const sessionOrder: DiagramDoc[] = [];

/** Handle to a diagram loaded into the engine. Old handles are freed as new ones open. */
export function sessionFor(doc: DiagramDoc): number {
	const existing = sessions.get(doc);
	if (existing !== undefined) return existing;
	const engine = getEngine();
	const handle = engine.load_diagram(serializeDiagram(doc));
	sessions.set(doc, handle);
	sessionOrder.push(doc);
	while (sessionOrder.length > MAX_SESSIONS) {
		const oldest = sessionOrder.shift();
		const oldHandle = oldest && sessions.get(oldest);
		if (oldest && oldHandle !== undefined) {
			sessions.delete(oldest);
			engine.free_diagram(oldHandle);
		}
	}
	return handle;
}

export function standardOf(doc: DiagramDoc): StandardId {
	return doc.settings?.installationStandard ?? getDiagramDefaults().installationStandard;
}

/**
 * The settings hold values for one standard. A diagram set to another standard uses that
 * standard's own figures, as derating numbers chosen for one don't carry to another.
 */
export function sizingSettings(doc: DiagramDoc) {
	const standard = tables.standards[standardOf(doc)];
	const defaults = getDiagramDefaults();
	const isDefaultStandard = defaults.installationStandard === standard.id;
	return {
		systemVoltage: getSystemVoltage(doc),
		temperatureRating: isDefaultStandard ? defaults.temperatureRating : (standard.defaultTempRating ?? 90),
		allowedVoltageDrop: isDefaultStandard ? defaults.allowedVoltageDrop : standard.voltageDrop.critical,
		preferredUnit: doc.settings?.preferredUnit ?? preferredCableUnit(standard.id),
		installationStandard: standard.id,
		defaultAmbientTempC: isDefaultStandard ? defaults.defaultAmbientTempC : standard.defaultAmbientC,
		defaultGroupedCircuits: isDefaultStandard ? defaults.defaultGroupedCircuits : 1,
		defaultInstallationMethod: isDefaultStandard ? defaults.defaultInstallationMethod : standard.defaultMethodId,
		buffers: sizingBuffers(defaults)
	};
}

export function getSystemVoltage(doc: DiagramDoc): number {
	if (doc.nodes.length === 0) return FALLBACK_SYSTEM_VOLTAGE;
	return getEngine().get_system_voltage(sessionFor(doc));
}

export function getBatteryBankAh(doc: DiagramDoc): number | null {
	if (doc.nodes.length === 0) return null;
	return getEngine().get_battery_bank_ah(sessionFor(doc)) ?? null;
}

// Geometry -------------------------------------------------------------------

interface NodeGeometry {
	ports: { id: string; x: number; y: number; normalX: number; normalY: number }[];
	edgeNormals?: { side: string; x: number; y: number }[];
}

// Keyed on the ports array, which keeps its identity while a node is dragged.
const geometryCache = new WeakMap<CatalogPort[], { key: string; geometry: NodeGeometry }>();

function nodeGeometry(node: DiagramNode): NodeGeometry {
	const { rotation, flipHorizontal, flipVertical } = node.data;
	const key = `${node.width}x${node.height}/${String(rotation)}/${String(flipHorizontal)}/${String(flipVertical)}`;
	const cached = geometryCache.get(node.ports);
	if (cached?.key === key) return cached.geometry;
	const geometry = JSON.parse(getEngine().node_geometry(JSON.stringify(toEngineNode(node)))) as NodeGeometry;
	geometryCache.set(node.ports, { key, geometry });
	return geometry;
}

/** Where the engine puts a node's ports, for ports that don't state an exact offset. */
export function placePorts(node: unknown): { id: string; x: number; y: number }[] {
	return (JSON.parse(getEngine().node_geometry(JSON.stringify(node))) as NodeGeometry).ports;
}

/** Which way a side of a part faces, once rotated and flipped. */
export function edgeNormal(node: DiagramNode, side: string): Point {
	const found = nodeGeometry(node).edgeNormals?.find((item) => item.side === side);
	return found ? { x: found.x, y: found.y } : { x: 0, y: 0 };
}

export interface PortAnchor {
	point: Point;
	normal: Point;
}

/** A port's position on the canvas. The engine snaps ports to its grid, so routes meet them exactly. */
export function portAnchor(node: DiagramNode, port: CatalogPort): PortAnchor {
	const placed = nodeGeometry(node).ports.find((candidate) => candidate.id === port.id);
	if (!placed) throw new Error(`The engine has no port "${port.id}" on ${node.label}.`);
	return {
		point: { x: node.x + placed.x, y: node.y + placed.y },
		normal: { x: placed.normalX, y: placed.normalY }
	};
}

const NEARLY_ALIGNED = 2;

/** Ports can sit a pixel off the grid, which leaves a slant the eye catches. Interior points move to fix it. */
function squareUp(path: Point[]): Point[] {
	const last = path.length - 1;
	for (let index = 1; index <= last; index++) {
		const previous = path[index - 1] as Point;
		const current = path[index] as Point;
		const dx = Math.abs(current.x - previous.x);
		const dy = Math.abs(current.y - previous.y);
		if (dx === 0 || dy === 0 || (dx >= NEARLY_ALIGNED && dy >= NEARLY_ALIGNED)) continue;
		const axis = dx < dy ? 'x' : 'y';
		if (index < last) current[axis] = previous[axis];
		else previous[axis] = current[axis];
	}
	return path;
}

export function orthogonalPath(points: Point[]): Point[] {
	const flat = new Float64Array(points.flatMap((point) => [point.x, point.y]));
	const result = getEngine().normalize_orth_polyline(flat);
	const path: Point[] = [];
	for (let index = 0; index + 1 < result.length; index += 2) {
		path.push({ x: result[index] ?? 0, y: result[index + 1] ?? 0 });
	}
	return squareUp(path);
}

// Routing --------------------------------------------------------------------

interface RoutedWire {
	midpoints: { x: number; y: number }[];
	routingMode: DiagramWire['routingMode'];
	bundleId?: string | null;
	bundleOrder?: number | null;
	bundleSpec?: unknown;
}

interface RoutingAnswer {
	same: boolean;
	wires: (RoutedWire | null)[];
}

/** A stub is the short lead out of a port. The engine needs to know which they are next time it routes. */
const toPoints = (midpoints: (Point & { id?: unknown })[]): Point[] => midpoints.map(({ x, y, isPortStub }) => (isPortStub ? { x, y, isPortStub } : { x, y }));

function applyRouting(doc: DiagramDoc, answer: RoutingAnswer): DiagramDoc {
	if (answer.same) return doc;
	return {
		...doc,
		wires: doc.wires.map((wire, index) => {
			const routed = answer.wires[index];
			if (!routed) return wire;
			const { bundleId: _bundleId, bundleOrder: _bundleOrder, bundleSpec: _bundleSpec, ...rest } = wire;
			return {
				...rest,
				midpoints: toPoints(routed.midpoints),
				routingMode: routed.routingMode,
				...(routed.bundleId ? { bundleId: routed.bundleId } : {}),
				...(routed.bundleOrder !== null && routed.bundleOrder !== undefined ? { bundleOrder: routed.bundleOrder } : {}),
				...(routed.bundleSpec ? { bundleSpec: routed.bundleSpec } : {})
			};
		})
	};
}

export function routeNewWire(doc: DiagramDoc, wire: DiagramWire): Point[] {
	const existing = doc.wires.map(toEngineWire);
	const options = {
		nodes: doc.nodes.map(toEngineNode),
		wire: toEngineWire(wire),
		grid: GRID,
		existingWires: existing,
		allWires: existing,
		allWiresAreExisting: true
	};
	return toPoints(JSON.parse(getEngine().route_wire_midpoints(JSON.stringify(options))) as Point[]);
}

/**
 * Lays a new wire among the others. Wires beside it can make room, so
 * this gives back every wire, the new one last.
 */
export function connectWire(doc: DiagramDoc, wire: DiagramWire): DiagramDoc {
	const options = JSON.stringify({ fresh: toEngineWire(wire), grid: GRID });
	const answer = getEngine().route_new_wire(serializeDiagram(doc), options);
	const routed = applyRouting({ ...doc, wires: [...doc.wires, wire] }, JSON.parse(answer) as RoutingAnswer);
	const fresh = routed.wires[routed.wires.length - 1] as DiagramWire;
	// With nothing to route around, the engine reports no change and leaves the wire without a route.
	return fresh.midpoints.length > 0 ? routed : { ...routed, wires: routed.wires.map((other) => (other === fresh ? { ...fresh, midpoints: routeNewWire(doc, wire) } : other)) };
}

/** Separates wires sharing a corridor, within `scopeWireIds` if given. Builders run this after inserting a group. */
export function tidyCorridors(doc: DiagramDoc, scopeWireIds?: string[]): DiagramDoc {
	const options = JSON.stringify({ grid: GRID, ...(scopeWireIds ? { scopeWireIds } : {}) });
	return applyRouting(doc, JSON.parse(getEngine().tidy_corridors(serializeDiagram(doc), options)) as RoutingAnswer);
}

/** Lengthens a bundle along the run its members actually share. */
export function growBundleSpan(doc: DiagramDoc, bundleId: string): DiagramDoc {
	const options = JSON.stringify({ bundleId, grid: GRID });
	return applyRouting(doc, JSON.parse(getEngine().grow_bundle_span(serializeDiagram(doc), options)) as RoutingAnswer);
}

/** The stretch these wires could share as a bundle, if there is one. `near` picks between several. */
export function sharedCorridorSpan(doc: DiagramDoc, leads: DiagramWire[], near?: Point): Point[] | null {
	const input = { nodes: doc.nodes.map(toEngineNode), leads: leads.map(toEngineWire), grid: GRID, ...(near ? { near } : {}) };
	return JSON.parse(getEngine().compute_shared_corridor_span(JSON.stringify(input))) as Point[] | null;
}

/** Routes one wire around just the wires given, for laying several in turn. */
export function routeAmong(nodes: DiagramNode[], wire: DiagramWire, existing: DiagramWire[], all: DiagramWire[]): Point[] {
	const options = { nodes: nodes.map(toEngineNode), wire: toEngineWire(wire), grid: GRID, existingWires: existing.map(toEngineWire), allWires: all.map(toEngineWire), allWiresAreExisting: false };
	return toPoints(JSON.parse(getEngine().route_wire_midpoints(JSON.stringify(options))) as Point[]);
}

/** Routes one wire around the others, leaving more room around parts when `padding` is given. */
export function routeWireWithPadding(doc: DiagramDoc, wire: DiagramWire, padding?: number): Point[] {
	const options = {
		nodes: doc.nodes.map(toEngineNode),
		wire: toEngineWire(wire),
		grid: GRID,
		...(padding === undefined ? {} : { padding }),
		existingWires: doc.wires.filter((other) => other.id !== wire.id).map(toEngineWire),
		allWires: doc.wires.map(toEngineWire),
		allWiresAreExisting: false
	};
	return toPoints(JSON.parse(getEngine().route_wire_midpoints(JSON.stringify(options))) as Point[]);
}

/** Bundles follow their members, so they're redrawn whenever routes change. */
export function bakeBundles(doc: DiagramDoc): DiagramDoc {
	if (!doc.wires.some((wire) => wire.bundleId)) return doc;
	const options = JSON.stringify({ grid: GRID });
	return applyRouting(doc, JSON.parse(getEngine().bake_all_bundles(serializeDiagram(doc), options)) as RoutingAnswer);
}

/** Reroutes the wires affected by these nodes having moved or changed. */
export function rerouteAround(doc: DiagramDoc, changedNodeIds: string[], how: { adjustManual?: boolean; rigidWhenBothChanged?: boolean } = {}): DiagramDoc {
	const options = JSON.stringify({ changedNodeIds, grid: GRID, ...how });
	const routed = applyRouting(doc, JSON.parse(getEngine().route_all_auto_wires(serializeDiagram(doc), options)) as RoutingAnswer);
	return bakeBundles(routed);
}

/** Gives any automatic wire without a route one, as after adding wires. */
export function rerouteAuto(doc: DiagramDoc): DiagramDoc {
	const options = JSON.stringify({ grid: GRID });
	return bakeBundles(applyRouting(doc, JSON.parse(getEngine().route_all_auto_wires(serializeDiagram(doc), options)) as RoutingAnswer));
}

/** Routes these wires again, leaving the rest as they are. */
export function rerouteWires(doc: DiagramDoc, wireIds: string[]): DiagramDoc {
	const options = JSON.stringify({ onlyWireIds: wireIds, grid: GRID });
	return bakeBundles(applyRouting(doc, JSON.parse(getEngine().route_all_auto_wires(serializeDiagram(doc), options)) as RoutingAnswer));
}

/** Ties short pairs together, such as a fuse box way's positive and negative running to a load. */
export function tieWires(doc: DiagramDoc, groups: string[][]): DiagramDoc {
	if (groups.length === 0) return doc;
	const options = JSON.stringify({ groups: groups.map((group) => [group, crypto.randomUUID()]), grid: GRID });
	return applyRouting(doc, JSON.parse(getEngine().tie_groups(serializeDiagram(doc), options)) as RoutingAnswer);
}

/** Runs wires together as one bundle. Null means the engine found no shared route for them. */
export function bundleWires(doc: DiagramDoc, wireIds: string[]): DiagramDoc | null {
	if (wireIds.length < 2) return null;
	const options = JSON.stringify({ wireIds, bundleId: crypto.randomUUID(), grid: GRID });
	const answer = getEngine().bundle_wires(serializeDiagram(doc), options);
	return answer === 'null' ? null : applyRouting(doc, JSON.parse(answer) as RoutingAnswer);
}

/** Whether these wires run together closely enough to be worth offering as a bundle. */
export function isBundleWorthOffering(doc: DiagramDoc, wireIds: string[], grid = GRID): boolean {
	const options = JSON.stringify({ wireIds, bundleId: 'offer', grid, firstFit: true, worthOffering: true });
	return getEngine().bundle_wires(serializeDiagram(doc), options) !== 'null';
}

interface PlacedBundleOptions {
	placed?: boolean;
}

/** Re-settles one bundle around its spine. `placed` keeps the spine where it was put. */
export function settleAndBakeBundle(doc: DiagramDoc, bundleId: string, options: PlacedBundleOptions = {}): DiagramDoc {
	const args = JSON.stringify({ bundleId, grid: GRID, placed: options.placed });
	return applyRouting(doc, JSON.parse(getEngine().settle_and_bake_bundle(serializeDiagram(doc), args)) as RoutingAnswer);
}

export function bakeBundle(doc: DiagramDoc, bundleId: string): DiagramDoc {
	const args = JSON.stringify({ bundleId, grid: GRID });
	return applyRouting(doc, JSON.parse(getEngine().bake_bundle(serializeDiagram(doc), args)) as RoutingAnswer);
}

export function membersStillCoverSpine(doc: DiagramDoc, bundleId: string): boolean {
	return getEngine().members_still_cover_spine(serializeDiagram(doc), JSON.stringify({ bundleId }));
}

/** The whole stretch a bundle's cables travel together, which its span can slide along. */
export function naturalCorridor(doc: DiagramDoc, bundleId: string, spine: Point[], leadIds: string[]): Point[] | null {
	const answer = JSON.parse(getEngine().natural_corridor(serializeDiagram(doc), JSON.stringify({ bundleId, spine, leadIds }))) as Point[] | null;
	return answer;
}

/** Routes every automatic wire from scratch, for a diagram that has only just been built. */
export function rerouteAll(doc: DiagramDoc, options: { rerouteManual?: boolean } = {}): DiagramDoc {
	const args = JSON.stringify({ grid: GRID, force: true, rerouteManual: options.rerouteManual === true });
	return applyRouting(doc, JSON.parse(getEngine().route_all_auto_wires(serializeDiagram(doc), args)) as RoutingAnswer);
}

// Layout ---------------------------------------------------------------------

interface LayoutZone {
	nodeId?: string;
	key?: string;
	label: string;
	x: number;
	y: number;
	width: number;
	height: number;
	fill?: string;
	stroke?: string;
}

interface LayoutAnswer {
	didLayout: boolean;
	moves?: { id: string; x: number; y: number }[];
	rotations?: { id: string; rotation: number }[];
	routed?: RoutingAnswer;
	zones?: LayoutZone[];
	zoneNodeIdsToRemove?: string[];
	studPlacements?: { nodeId: string; portId: string; side: CatalogPort['side']; offset: number }[];
	wireUpdates?: { wireId: string; sourcePortId?: string; targetPortId?: string }[];
}

/** A zone the engine asks for, drawn like any other zone. */
function newLayoutZone(zone: LayoutZone): DiagramNode {
	return {
		id: crypto.randomUUID(),
		componentId: 'area',
		type: 'area',
		label: zone.label,
		brand: 'generic',
		hasModels: false,
		category: 'general',
		shape: null,
		x: zone.x,
		y: zone.y,
		width: zone.width,
		height: zone.height,
		ports: [],
		data: {
			zIndex: -1,
			fillColor: zone.fill,
			strokeColor: zone.stroke,
			strokeWidth: 2,
			opacity: 35,
			labelFontSizePx: 36,
			showLabel: true,
			locked: true,
			...(zone.key ? { autoZone: zone.key } : {})
		}
	};
}

function applyLayout(doc: DiagramDoc, answer: LayoutAnswer): DiagramDoc {
	if (!answer.didLayout) return doc;
	const moves = new Map((answer.moves ?? []).map((move) => [move.id, move]));
	const rotations = new Map((answer.rotations ?? []).map((turn) => [turn.id, turn.rotation]));
	const removed = new Set(answer.zoneNodeIdsToRemove ?? []);
	const zones = answer.zones ?? [];
	const zoneByNode = new Map(zones.flatMap((zone) => (zone.nodeId === undefined ? [] : [[zone.nodeId, zone] as const])));
	const studs = new Map((answer.studPlacements ?? []).map((stud) => [`${stud.nodeId}:${stud.portId}`, stud]));
	const nodes = doc.nodes
		.filter((node) => !removed.has(node.id))
		.map((node) => {
			const zone = zoneByNode.get(node.id);
			if (zone) {
				const { rotation: _rotation, ...data } = node.data;
				return { ...node, x: zone.x, y: zone.y, width: zone.width, height: zone.height, data };
			}
			const move = moves.get(node.id);
			const rotation = rotations.get(node.id);
			let placed = move ? { ...node, x: move.x, y: move.y } : node;
			if (rotation !== undefined) placed = { ...placed, data: { ...placed.data, rotation } };
			if (node.ports.some((port) => studs.has(`${node.id}:${port.id}`))) {
				placed = {
					...placed,
					ports: placed.ports.map((port) => {
						const stud = studs.get(`${node.id}:${port.id}`);
						return stud ? { ...port, side: stud.side, offset: stud.offset } : port;
					})
				};
			}
			return placed;
		});
	const wireUpdates = new Map((answer.wireUpdates ?? []).map((update) => [update.wireId, update]));
	const moved: DiagramDoc = {
		...doc,
		nodes: [...nodes, ...zones.filter((zone) => zone.nodeId === undefined).map(newLayoutZone)],
		wires: doc.wires.map((wire) => {
			const update = wireUpdates.get(wire.id);
			if (!update) return wire;
			return { ...wire, ...(update.sourcePortId === undefined ? {} : { sourcePortId: update.sourcePortId }), ...(update.targetPortId === undefined ? {} : { targetPortId: update.targetPortId }) };
		})
	};
	return answer.routed ? applyRouting(moved, answer.routed) : moved;
}

export function autoLayout(doc: DiagramDoc, layout: { template?: boolean } = {}): DiagramDoc {
	const options = JSON.stringify({ template: layout.template === true, zones: [], assignments: {} });
	return applyLayout(doc, JSON.parse(getEngine().auto_layout(serializeDiagram(doc), options)) as LayoutAnswer);
}

/** Lines components up. Given ids, only those move. */
export function tidyLayout(doc: DiagramDoc, only: string[] = []): DiagramDoc {
	return tidyLayoutReport(doc, only).doc;
}

/** The tidied drawing and what tidying did, for its message. */
export function tidyLayoutReport(doc: DiagramDoc, only: string[] = []): { doc: DiagramDoc; rowsAligned: number; columnsAligned: number; reroutedCount: number; skippedCount: number } {
	const answer = JSON.parse(getEngine().tidy_layout(serializeDiagram(doc), JSON.stringify({ only }))) as LayoutAnswer & { rowsAligned?: number; columnsAligned?: number; reroutedCount?: number; skippedCount?: number };
	return { doc: applyLayout(doc, answer), rowsAligned: answer.rowsAligned ?? 0, columnsAligned: answer.columnsAligned ?? 0, reroutedCount: answer.reroutedCount ?? 0, skippedCount: answer.skippedCount ?? 0 };
}

// System design --------------------------------------------------------------

/** Asks the engine to design a whole system. Throws its own explanation if it refuses. */
/** Whether a part with these port types is a DC or an AC load, if it's a load at all. */
export function loadCircuit(componentId: string, portTypes: string[]): 'dc' | 'ac' | null {
	return (getEngine().load_circuit(componentId, JSON.stringify(portTypes)) as 'dc' | 'ac' | undefined) ?? null;
}

/** A property the engine finds by meaning rather than id: every alias and unit of it counts. */
export function readConcept(properties: unknown[], concept: string): { index: number | null; numeric: number | null; text: string | null } {
	return JSON.parse(getEngine().read_concept(JSON.stringify({ data: { properties }, concept, exactIds: false, rangeEnd: null }))) as { index: number | null; numeric: number | null; text: string | null };
}

export const readConceptNumber = (properties: unknown[], concept: string): number | null => readConcept(properties, concept).numeric;

export function designSystem<Plan>(input: unknown): Plan {
	const answer = JSON.parse(getEngine().design_system(stripLoneSurrogates(JSON.stringify(input)))) as {
		plan?: Plan;
		error?: { code: string; message: string };
	};
	if (answer.error) throw new Error(answer.error.message);
	if (!answer.plan) throw new Error('The engine returned no plan.');
	return answer.plan;
}

/** The parts the engine would accept in each role of a design. Throws its own explanation if it refuses. */
export function designAlternatives<Alternatives>(input: unknown): Alternatives {
	const answer = JSON.parse(getEngine().design_alternatives(stripLoneSurrogates(JSON.stringify(input)))) as {
		alternatives?: Alternatives;
		error?: { code: string; message: string };
	};
	if (answer.error) throw new Error(answer.error.message);
	if (!answer.alternatives) throw new Error('The engine returned no alternatives.');
	return answer.alternatives;
}

/** Batteries on a vehicle's own electrics, as opposed to the house bank. */
export function vehicleBatteryIds(doc: DiagramDoc): Set<string> {
	if (doc.nodes.length === 0) return new Set();
	return new Set(JSON.parse(getEngine().vehicle_battery_ids(sessionFor(doc))) as string[]);
}

export interface SwitchPosition {
	id: string;
	label: string;
}

export interface SwitchTopology {
	id: string;
	label: string;
	positions: SwitchPosition[];
}

const topologyCache = new WeakMap<DiagramNode, SwitchTopology | null>();

/** What a switch does in each position, or null when a part isn't a switch. */
export function switchTopology(node: DiagramNode): SwitchTopology | null {
	const known = topologyCache.get(node);
	if (known !== undefined) return known;
	const { id, type, data, ports } = toEngineNode(node);
	const topology = JSON.parse(getEngine().switch_topology(JSON.stringify({ id, type, data, ports }))) as SwitchTopology | null;
	topologyCache.set(node, topology);
	return topology;
}

export function isMultiStepTopology(id: string | undefined): boolean {
	return getEngine().is_multi_step_topology(id ?? '');
}

/** For a multi-step rotary switch: the family it belongs to, used to name its other position counts. */
export function multiStepPlan(id: string | undefined): string | null {
	return getEngine().multi_step_plan(id ?? '') ?? null;
}

export interface ArraySummary {
	totalWattage: number;
	totalIsc: number | null;
	totalImp: number | null;
	singleStringIsc: number | null;
	singleStringImp: number | null;
}

/** How much a panel's open-circuit voltage rises at this temperature. */
export const coldVocMultiplier = (temperatureC: number): number => getEngine().cold_voc_multiplier(temperatureC);

/** An array's electrical totals, for panels grouped into strings. */
export function stringSummary(panels: DiagramNode[], series: number): ArraySummary {
	const parallel = Math.max(1, Math.round(panels.length / series));
	const strings = Array.from({ length: parallel }, (_, index) => ({
		panelIds: panels.slice(index * series, index * series + series).map((panel) => panel.id)
	}));
	const group = {
		strings,
		maxPanelsPerString: series,
		parallelStringCount: parallel,
		totalPanels: panels.length,
		isPureParallel: series === 1 && parallel > 1,
		isPureSeries: parallel === 1
	};
	const doc: DiagramDoc = { version: 1, nodes: panels, wires: [] };
	return JSON.parse(getEngine().get_string_electrical_summary(sessionFor(doc), JSON.stringify(group))) as ArraySummary;
}

// Validation -----------------------------------------------------------------

export type IssueSeverity = 'safety' | 'review' | 'info';

export interface DiagramIssue {
	id: string;
	ruleId: string;
	instanceKey: string;
	severity: IssueSeverity;
	category: string;
	title: string;
	message: string;
	explanation: string;
	relatedNodeIds: string[];
	relatedWireIds: string[];
	dismissed: boolean;
	/** What "Fix it for me" does, when the engine knows. */
	autoFix?: AutoFix;
	/** Offers to split a cable too thick for its lugs into parallel runs. */
	strandStepper?: { wireId: string; suggestedCount: number };
	actionButton?: { label: string; action: string };
	detailItems?: string[];
	detailLabel?: string;
	/** Another issue on the same cable or device. Fixing that one fixes this too. */
	coveredBy?: string;
	imageUrl?: string;
}

export type AutoFix =
	| { type: 'set-wire-size'; wireIds: string[]; mm2: number; owned?: boolean }
	| { type: 'set-wire-sizes'; fixes: { wireId: string; mm2: number }[] }
	| { type: 'open-cable-runs' }
	| { type: 'set-fuse-rating'; nodeId: string; rating: number }
	| { type: 'set-distributor-fuse'; nodeId: string; slotIndex: number; rating: number }
	| { type: 'set-node-property'; nodeId: string; propertyId: string; value: string }
	| { type: 'set-parallel-strand-count'; wireId: string; count: number };

export function validateDiagram(doc: DiagramDoc): DiagramIssue[] {
	if (doc.nodes.length === 0) return [];
	const options = { ...sizingSettings(doc), dismissedInstanceKeys: doc.dismissedIssueKeys ?? [] };
	const issues = JSON.parse(getEngine().run_validation(sessionFor(doc), JSON.stringify(options))) as DiagramIssue[];
	const carried = doc.dismissedIssueKeys?.length ? carriedDismissals(doc.dismissedIssueKeys, issues, validationRekeys()) : null;
	return carried ? issues.map((issue) => (carried.has(issue.instanceKey) ? { ...issue, dismissed: true } : issue)) : issues;
}

let rekeys: Map<string, string> | null = null;

function validationRekeys(): Map<string, string> {
	if (!rekeys) {
		const rules = JSON.parse((getEngine() as unknown as { validation_rules(): string }).validation_rules()) as { id: string; rekey?: string }[];
		rekeys = new Map(rules.flatMap((rule) => (rule.rekey ? [[rule.id, rule.rekey] as const] : [])));
	}
	return rekeys;
}

/** A rule that changed how it words its keys: an old dismissal still covers the issue it meant. */
export function carriedDismissals(dismissed: readonly string[], issues: Pick<DiagramIssue, 'ruleId' | 'instanceKey' | 'relatedNodeIds'>[], rules: ReadonlyMap<string, string>): Set<string> {
	const carried = new Set(dismissed);
	const current = new Set(issues.map((issue) => issue.instanceKey));
	for (const key of dismissed) {
		if (current.has(key)) continue;
		const parts = key.split('|');
		if (parts.length !== 3) continue;
		const [ruleId, nodes] = parts as [string, string, string];
		const how = rules.get(ruleId);
		if (!how) continue;
		const named = new Set(nodes ? nodes.split(',') : []);
		for (const issue of issues) {
			if (issue.ruleId !== ruleId || carried.has(issue.instanceKey)) continue;
			const related = issue.relatedNodeIds;
			const matches =
				how === 'subset' ? related.length > 0 && related.every((id) => named.has(id)) : how === 'superset' ? named.size > 0 && [...named].every((id) => related.includes(id)) : related.length > 0 && named.has(related[0] as string);
			if (matches) carried.add(issue.instanceKey);
		}
	}
	return carried;
}

// Sizing ---------------------------------------------------------------------

export interface SettledFuse {
	fuseNodeId: string;
	rating: number;
	value: string;
	calculationInfo: unknown;
	/** The model in the part's range that has this rating. */
	modelId?: string;
	/** Nothing in the part's range goes high enough. */
	overCapacity?: { title: string; required: number; largest: number };
}

/** The fuse and breaker ranges of the parts in a diagram, which the engine picks ratings from. */
export function breakerCatalogueFor(doc: DiagramDoc): Record<string, unknown> {
	const ranges = breakerCatalogue as Record<string, unknown>;
	return Object.fromEntries(doc.nodes.flatMap((node) => (ranges[node.componentId] ? [[node.componentId, ranges[node.componentId]]] : [])));
}

export interface SettleAnswer {
	settled: boolean;
	rounds: number;
	fuses: SettledFuse[];
	wires: { wireId: string; wireSize: number; wireSizeUnit: string }[];
	slots: { nodeId: string; fuses: unknown[] }[];
}

export interface SizingResult {
	doc: DiagramDoc;
	fusesSized: number;
	wiresSized: number;
}

const RATED_CURRENT = 'rated-current';

/** The working a rating typed by hand carries. Sizing leaves it alone unless forced. */
export const MANUAL_FUSE_RATING = { ratedCurrent: 0, calculatedMin: 0, source: 'Manual entry', wasAutoSized: false, userOverride: true };

function settleAnswer(doc: DiagramDoc, force: boolean, cables: boolean): SettleAnswer {
	const options = {
		...sizingSettings(doc),
		scope: { kind: 'whole' },
		force,
		onlyAutoSized: false,
		cables,
		catalogue: breakerCatalogueFor(doc)
	};
	const answer = JSON.parse(getEngine().settle(sessionFor(doc), JSON.stringify(options))) as SettleAnswer;
	if (!answer.settled) throw new Error(`Fuses and cable sizes did not settle within ${answer.rounds} passes.`);
	return answer;
}

const isRatedCurrent = (property: { id: string; name?: string }): boolean => property.id === RATED_CURRENT || property.id === 'rating' || property.name?.toLowerCase() === 'rated current';

/** A settled fuse on its part: its new rating, and the model in the range that has it. */
function fitFuse(node: DiagramNode, fuse: SettledFuse): DiagramNode {
	const rate = (properties: DiagramNode['modelProperties']): NonNullable<DiagramNode['modelProperties']> => {
		const list = [...(properties ?? [])];
		const index = list.findIndex(isRatedCurrent);
		const existing = list[index];
		if (existing) list[index] = { ...existing, value: fuse.value, calculationInfo: fuse.calculationInfo } as (typeof list)[number];
		else list.push({ id: RATED_CURRENT, name: 'Rated Current', value: fuse.value, visible: true, isDefault: true, calculationInfo: fuse.calculationInfo } as (typeof list)[number]);
		return list;
	};
	const { modelWarning: _warning, ...withoutWarning } = node.data;
	const model = fuse.modelId ? loadedComponentLibrary(node.componentId)?.models.find((candidate) => candidate.id === fuse.modelId) : undefined;
	if (model) {
		const fitted = node.modelId === model.id ? node : withModel(node, model);
		return { ...fitted, id: node.id, x: node.x, y: node.y, modelProperties: rate(fitted.modelProperties), data: { ...withoutWarning, ...fitted.data, rating: fuse.value } };
	}
	if (fuse.overCapacity) {
		const { title, required, largest } = fuse.overCapacity;
		const { modelId: _modelId, subtitle: _subtitle, ...rest } = node;
		return {
			...rest,
			modelProperties: rate(node.modelProperties),
			data: { ...node.data, rating: fuse.value, modelWarning: `No ${title} model is rated for ${required} A (largest catalogued is ${largest} A). Pick a different breaker series.` }
		};
	}
	return { ...node, modelProperties: rate(node.modelProperties), data: { ...withoutWarning, rating: fuse.value } };
}

export function withFuses(doc: DiagramDoc, answer: SettleAnswer): DiagramNode[] {
	const fuses = new Map(answer.fuses.map((fuse) => [fuse.fuseNodeId, fuse]));
	const slots = new Map(answer.slots.map((slot) => [slot.nodeId, slot.fuses]));
	return doc.nodes.map((unsized) => {
		// A board's own fuses, one per way. Cable sizes depend on them next time round.
		const boardFuses = slots.get(unsized.id);
		const node = boardFuses ? { ...unsized, data: { ...unsized.data, fuses: boardFuses } } : unsized;
		const fuse = fuses.get(node.id);
		return fuse ? fitFuse(node, fuse) : node;
	});
}

function withWireSizes(doc: DiagramDoc, answer: SettleAnswer): DiagramWire[] {
	const sizes = new Map(answer.wires.map((wire) => [wire.wireId, wire]));
	return doc.wires.map((wire) => {
		const size = sizes.get(wire.id);
		if (!size || wire.isAutoSized === false) return wire;
		return { ...wire, wireSize: size.wireSize, wireSizeUnit: size.wireSizeUnit, isAutoSized: true };
	});
}

/** Sizes every fuse and auto-sized cable together, as each one affects the others. */
export function sizeSystem(doc: DiagramDoc): SizingResult {
	if (doc.wires.length === 0) return { doc, fusesSized: 0, wiresSized: 0 };
	const answer = settleAnswer(doc, false, true);
	const sizes = new Set(answer.wires.map((wire) => wire.wireId));
	return {
		fusesSized: answer.fuses.length,
		wiresSized: doc.wires.filter((wire) => wire.isAutoSized !== false && sizes.has(wire.id)).length,
		doc: { ...doc, nodes: withFuses(doc, answer), wires: withWireSizes(doc, answer) }
	};
}

/** Wires with a size someone set by hand, which a recalculation asks about first. */
export const countCustomWires = (doc: DiagramDoc): number => doc.wires.filter((wire) => wire.isAutoSized === false).length;

export interface FuseRecalculation {
	doc: DiagramDoc;
	/** Fuses whose rating changed. */
	changed: number;
}

const fuseSignature = (node: DiagramNode): string =>
	JSON.stringify([node.modelProperties?.find((property) => property.id === RATED_CURRENT)?.value, node.data['fuses']]);

/** Resizes fuses only. `force` overwrites ratings set by hand too. */
export function recalculateFuses(doc: DiagramDoc, force = false): FuseRecalculation {
	if (doc.wires.length === 0) return { doc, changed: 0 };
	const nodes = withFuses(doc, settleAnswer(doc, force, false));
	const changed = nodes.filter((node, index) => fuseSignature(node) !== fuseSignature(doc.nodes[index] as DiagramNode)).length;
	return { changed, doc: changed > 0 ? { ...doc, nodes } : doc };
}

interface EngineFuseSlot {
	label?: string;
	amp?: string;
	position?: number;
	connectedNodeId?: string;
	calculationInfo?: unknown;
	[key: string]: unknown;
}

/** What the engine would rate one board's slots at, without changing anything. */
export function suggestedSlots(doc: DiagramDoc, nodeId: string): EngineFuseSlot[] {
	if (doc.wires.length === 0) return [];
	const options = { ...sizingSettings(doc), scope: { kind: 'nodes', nodeIds: [nodeId] }, force: true, onlyAutoSized: false, cables: false };
	const answer = JSON.parse(getEngine().settle(sessionFor(doc), JSON.stringify(options))) as SettleAnswer;
	return (answer.slots.find((slot) => slot.nodeId === nodeId)?.fuses ?? []) as EngineFuseSlot[];
}

export interface ConnectedComponent {
	nodeId: string;
	label: string;
	groupedNodes?: { nodeId: string }[];
	groupType?: string;
}

/** What's wired to a board's outgoing side, offered as what each slot protects. */
export function connectedComponents(doc: DiagramDoc, nodeId: string, kind: 'batteries' | 'appliances' | 'all'): ConnectedComponent[] {
	const engine = getEngine();
	const session = sessionFor(doc);
	const json =
		kind === 'batteries'
			? engine.find_connected_batteries(session, nodeId)
			: kind === 'appliances'
				? engine.find_connected_dc_appliances(session, nodeId)
				: engine.find_connected_components(session, nodeId);
	return JSON.parse(json) as ConnectedComponent[];
}

export interface SlotRating {
	rating: string;
	calculationInfo?: Record<string, unknown>;
}

const slotOptions = (doc: DiagramDoc, extra: { systemVoltage?: number; force?: boolean; everyPosition?: boolean } = {}): string =>
	JSON.stringify({ installationStandard: standardOf(doc), buffers: sizingBuffers(getDiagramDefaults()), force: false, ...extra });

/** The fuse family a way takes, given what's wired to the slot. */
export function slotFuseFamily(doc: DiagramDoc, nodeId: string, connectedIds: string[], way: number | undefined): string | null {
	return JSON.parse(getEngine().slot_fuse_family(sessionFor(doc), nodeId, JSON.stringify(connectedIds), way)) as string | null;
}

/** The rating for a slot protecting one connected part, or a group of them. */
export function slotRatingFor(doc: DiagramDoc, nodeId: string, candidate: ConnectedComponent): SlotRating {
	return JSON.parse(getEngine().suggest_distributor_slot_rating_for_group(sessionFor(doc), nodeId, JSON.stringify(candidate), slotOptions(doc))) as SlotRating;
}

/** The rating for one more Class-T fuse on a power-in, sized from the battery side. */
export function classTSlotRating(doc: DiagramDoc, nodeId: string): SlotRating | null {
	return JSON.parse(getEngine().size_main_battery_fuse_at_node(sessionFor(doc), nodeId, slotOptions(doc, { systemVoltage: getSystemVoltage(doc) }))) as SlotRating | null;
}

/** Every Class-T fuse a power-in should have, one per connected battery. */
export function classTSlots(doc: DiagramDoc, nodeId: string): EngineFuseSlot[] {
	return JSON.parse(getEngine().build_class_t_power_in_fuses(sessionFor(doc), nodeId, slotOptions(doc, { systemVoltage: getSystemVoltage(doc), force: true }))) as EngineFuseSlot[];
}

/** One breaker per string input on a PV combiner, whether or not it's wired yet. */
export function pvStringSlots(doc: DiagramDoc, nodeId: string): EngineFuseSlot[] {
	return JSON.parse(getEngine().build_pv_string_fuses(sessionFor(doc), nodeId, slotOptions(doc, { force: true, everyPosition: true }))) as EngineFuseSlot[];
}

/** Ratings set by hand, which a recalculation asks about first. */
export function countCustomFuses(doc: DiagramDoc): number {
	const engine = getEngine();
	const session = sessionFor(doc);
	return engine.count_user_overridden_fuses(session) + engine.count_user_overridden_distributor_fuses(session);
}

export function sizeWire(doc: DiagramDoc, wireId: string): CableSizing {
	const options = JSON.stringify(sizingSettings(doc));
	return JSON.parse(getEngine().size_wire(sessionFor(doc), wireId, options)) as CableSizing;
}

/** Whether the engine counts a part as something running off the AC side. */
export function isAcLoad(node: DiagramNode): boolean {
	const archetype = node.data['classifiedArchetype'];
	const capabilities = JSON.parse(
		getEngine().component_capabilities(node.componentId, typeof archetype === 'string' ? archetype : undefined)
	) as { isACLoad?: boolean };
	return capabilities.isACLoad === true;
}

/** What the engine knows a kind of component can do. These never change for a given component. */
export interface ComponentCapabilities {
	isACDistributionPanel: boolean;
	isFuseBox: boolean;
	isDinRail: boolean;
	isDinRailMount: boolean;
	isCombBusbar: boolean;
	isDirectConnectBus: boolean;
	isDirectConnectTerminalMount: boolean;
	hasDirectConnectTerminalPost: boolean;
	isPlug: boolean;
	isBattery: boolean;
	isSolarPanel: boolean;
	[key: string]: unknown;
}

const capabilitiesCache = new Map<string, ComponentCapabilities>();

export function componentCapabilities(componentId: string, archetype?: string): ComponentCapabilities {
	const key = `${componentId}|${archetype ?? ''}`;
	let found = capabilitiesCache.get(key);
	if (!found) {
		found = JSON.parse(getEngine().component_capabilities(componentId, archetype)) as ComponentCapabilities;
		capabilitiesCache.set(key, found);
	}
	return found;
}

export interface NodeDescription {
	isInverter: boolean;
	bondsNeutralInternally: boolean | null;
	isFuseBox: boolean;
	isConsumerUnit: boolean;
	isDistributorComponent: boolean;
	isSingleSlotFuseHolder: boolean;
	slotCapacity: number | null;
	distributorKind: string | null;
	slotProtects: string | null;
	isBattery: boolean;
	isSolarPanel: boolean;
	isDCFuseOrBreaker: boolean;
	isBusbar: boolean;
	[key: string]: unknown;
}

const descriptions = new WeakMap<object, NodeDescription>();

/** The engine's view of one part. Cached on its data, which only changes when the part does. */
export function describeNode(node: DiagramNode): NodeDescription {
	const cached = descriptions.get(node.data);
	if (cached && cached['__componentId'] === node.componentId && cached['__props'] === node.modelProperties) return cached;
	const { id, type, data } = toEngineNode(node);
	const found = JSON.parse(getEngine().describe_node(JSON.stringify({ id, type, data }))) as NodeDescription;
	found['__componentId'] = node.componentId;
	found['__props'] = node.modelProperties;
	descriptions.set(node.data, found);
	return found;
}

export function isShorePowerInlet(node: DiagramNode): boolean {
	const { id, type, data } = toEngineNode(node);
	const description = JSON.parse(getEngine().describe_node(JSON.stringify({ id, type, data }))) as { isShorePowerInlet?: boolean };
	return description.isShorePowerInlet === true;
}

const nodeDescriptions = new WeakMap<DiagramNode, Record<string, unknown>>();
const componentDescriptions = new Map<string, Record<string, unknown>>();

/** Everything the engine works out about one part: what it is and what it does. Kept per node object. */
export function describePart(node: DiagramNode): Record<string, unknown> {
	let description = nodeDescriptions.get(node);
	if (!description) {
		const { id, type, data } = toEngineNode(node);
		description = JSON.parse(getEngine().describe_node(JSON.stringify({ id, type, data }))) as Record<string, unknown>;
		nodeDescriptions.set(node, description);
	}
	return description;
}

const capabilityCache = new Map<string, Record<string, unknown>>();

/** What the engine says a kind of part can do, whatever is set on this one. */
export function partCapabilities(node: DiagramNode): Record<string, unknown> {
	const archetype = node.data['classifiedArchetype'];
	const id = node.componentId || node.type;
	const key = `${id}|${typeof archetype === 'string' ? archetype : ''}`;
	let capabilities = capabilityCache.get(key);
	if (!capabilities) {
		capabilities = JSON.parse(getEngine().component_capabilities(id, typeof archetype === 'string' ? archetype : undefined)) as Record<string, unknown>;
		capabilityCache.set(key, capabilities);
	}
	return capabilities;
}

/** The same, for a component with nothing set on it yet. */
export function describeComponent(componentId: string): Record<string, unknown> {
	let description = componentDescriptions.get(componentId);
	if (!description) {
		description = JSON.parse(getEngine().describe_node(JSON.stringify({ id: componentId, data: { componentId } }))) as Record<string, unknown>;
		componentDescriptions.set(componentId, description);
	}
	return description;
}

export function effectiveParallelCount(doc: DiagramDoc, wireId: string): number {
	return getEngine().effective_parallel_count(sessionFor(doc), wireId);
}

/** What a wire carries, as the engine resolves it from its ends and any override. */
export function wireType(doc: DiagramDoc, wireId: string): string | null {
	return JSON.parse(getEngine().wire_type(sessionFor(doc), wireId)) as string | null;
}

export function wireStrokeWidth(thickness: string, wireSize: number | undefined): number {
	return getEngine().wire_stroke_width(thickness, Number(wireSize ?? 0));
}

/** A gauge's cross-section in mm², or null if it isn't one. */
export function awgToMm2(awg: string): number | null {
	return getEngine().awg_to_mm2(awg) ?? null;
}

/** Where a cable's design current came from, in words. */
export function currentSourceLabel(source: string): string {
	return getEngine().current_source_label(source);
}

export function formatWireSize(size: number, unit: string): string {
	return getEngine().format_wire_size(size, unit);
}

// Circuits and energy flow ---------------------------------------------------

export interface CircuitRun {
	id: string;
	wireIds: string[];
	sourceNodeId: string;
	loadNodeId: string;
	description: string;
	circuitKind: string;
}

export function traceCircuits(doc: DiagramDoc): CircuitRun[] {
	if (doc.wires.length === 0) return [];
	return JSON.parse(getEngine().trace_circuit_runs(sessionFor(doc))) as CircuitRun[];
}

export interface EnergyNode {
	id: string;
	kind: string;
	power: 'live' | 'dead' | string;
	state: string | null;
	control: EnergyControl | null;
	amps: number | null;
	batteryMode: string | null;
	/** A hidden part, such as one inside a bolted group. */
	collapsed?: boolean;
	decoration?: boolean;
	arrayId?: string | null;
	ratedAmps?: number | null;
	maxAmps?: number | null;
	fuseLimited?: boolean;
	suppliedFraction?: number | null;
	wattsPerAmp?: number | null;
	outlet?: boolean;
	boardDevices?: EnergyBoardDevice[] | null;
}

export interface EnergyControl {
	kind: string;
	settableAmps?: boolean;
	positions: { id: string; label: string }[];
}

export interface EnergyBoardDevice {
	id: string;
	kind?: string;
	portId?: string;
	state: string | null;
	power?: string;
	control: EnergyControl | null;
}

export interface EnergyEdge {
	fromNodeId: string;
	toNodeId: string;
	wireIds: string[];
	live: boolean;
	flow: 'forward' | 'reverse' | string | null;
	amps: number | null;
}

export interface EnergyFlow {
	nodes: EnergyNode[];
	edges: EnergyEdge[];
}

/**
 * One choice made in a simulation. A part gets one entry for its position and set current,
 * and each device on a board gets its own.
 */
export interface NodeState {
	nodeId: string;
	deviceId?: string;
	state?: string;
	amps?: number;
}

export function simulateEnergyFlow(doc: DiagramDoc, nodeStates: NodeState[] = []): EnergyFlow {
	if (doc.nodes.length === 0) return { nodes: [], edges: [] };
	const options = JSON.stringify({ nodeStates: [...nodeStates].sort((a, b) => (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0)) });
	return JSON.parse(getEngine().simulate_energy_flow(sessionFor(doc), options)) as EnergyFlow;
}
