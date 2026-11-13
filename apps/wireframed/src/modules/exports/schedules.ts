import type { CatalogPort } from '@/modules/catalog';
import type { DiagramDoc, DiagramNode, DiagramWire } from '@/modules/diagram/types';
import { currentSourceLabel, getEngine, isMirroredLength, sessionFor, sizingSettings, sizeWire, toEngineNode, traceCircuits, validateDiagram, type CableSizing, type CircuitRun } from '@/modules/engine';
import { getDiagramDefaults } from '@/modules/settings/store';
import data from './schedule-data.json';

// Cable, protection and isolation schedules.

/** Fields from other tracks' per-wire editing. Read here so they count as soon as they land. */
type ScheduleWire = DiagramWire & {
	wireLengthUnit?: string;
	circuitRunLength?: number;
	circuitRunLengthUnit?: string;
	isSegmentLength?: boolean;
	colorOverride?: string;
	scheduleFunction?: string;
	scheduleFrom?: string;
	scheduleTo?: string;
	scheduleFuse?: string;
	scheduleMaxCurrentA?: number;
	scheduleColour?: string;
	scheduleCableType?: string;
	scheduleRoute?: string;
	scheduleNotes?: string;
};

interface Sizing extends CableSizing {
	rawFuseRating?: number | null;
	isUnderSized?: boolean;
}

interface Capabilities {
	isFuseBox?: boolean;
	isFusedBusbar?: boolean;
	isLynxDistributor?: boolean;
	isACDistributionPanel?: boolean;
	isDCFuseOrBreaker?: boolean;
	isInlineFuse?: boolean;
	isACProtection?: boolean;
	hasIntegratedMainFuse?: boolean;
	isIsolationSwitch?: boolean;
	isSelectorSwitch?: boolean;
	isInverter?: boolean;
	isChargeController?: boolean;
	isDCDCCharger?: boolean;
	isACDCCharger?: boolean;
}

interface NodeDescription {
	fuseFamily?: string | null;
}

interface SwitchTopology {
	label?: string;
	positions?: { label: string }[];
}

// Engine calls the schedules make that the app's typed bindings don't list yet.
interface ScheduleEngine {
	effective_parallel_count(handle: number, wireId: string): number;
	get_effective_voltage_for_wire(handle: number, wireId: string, systemVoltage: number): string;
	get_ac_voltage(handle: number): number;
	effective_archetype(componentId: string, classified?: string): string | undefined;
	slot_fuse_family(handle: number, nodeId: string, stylesJson: string, position: number): string;
	switch_topology(componentId: string): string;
	locate_property(propertiesJson: string, concept: string): number | undefined;
	component_capabilities(componentId: string, archetype?: string): string;
	describe_node(nodeJson: string): string;
	wire_area_mm2(size: number | undefined, sizeText: string | undefined, unit: string | undefined): number | undefined;
	format_wire_size(size: number, unit: string): string;
}

const scheduleEngine = (): ScheduleEngine => getEngine() as unknown as ScheduleEngine;

const engineNodeJson = (node: DiagramNode): string => {
	const { id, type, data } = toEngineNode(node);
	return JSON.stringify({ id, type, data });
};

export interface ScheduleUnits {
	imperial: boolean;
	lengthUnit: 'cm' | 'm' | 'inch' | 'feet';
	lengthLabel: string;
	sizeUnit: string;
}

const LENGTH_PER_METRE: Record<ScheduleUnits['lengthUnit'], number> = { cm: 100, m: 1, inch: 100 / 2.54, feet: 100 / 30.48 };
const LENGTH_LABELS: Record<ScheduleUnits['lengthUnit'], string> = { cm: 'cm', m: 'm', inch: 'in', feet: 'ft' };

export function scheduleUnits(system: 'metric' | 'imperial', sizeUnit?: string, lengthUnit?: ScheduleUnits['lengthUnit']): ScheduleUnits {
	const imperial = system === 'imperial';
	const allowed: ScheduleUnits['lengthUnit'][] = imperial ? ['inch', 'feet'] : ['cm', 'm'];
	const unit = lengthUnit && allowed.includes(lengthUnit) ? lengthUnit : (allowed[0] as ScheduleUnits['lengthUnit']);
	return { imperial, lengthUnit: unit, lengthLabel: LENGTH_LABELS[unit], sizeUnit: sizeUnit ?? (imperial ? 'AWG' : 'mm2') };
}

export const formatLength = (metres: number | null, units: ScheduleUnits): string => {
	if (metres === null || !Number.isFinite(metres)) return '';
	const places = units.lengthUnit === 'cm' || units.lengthUnit === 'inch' ? 10 : 1000;
	return String(Math.round(metres * LENGTH_PER_METRE[units.lengthUnit] * places) / places);
};

// Conductors --------------------------------------------------------------------------------

type ConductorEntry = { domain: string; conductor: string; caption: string; numberedCaption?: string[] };
const CONDUCTORS = data.conductors as unknown as Record<string, ConductorEntry>;
const ROLES = data.roles as Record<string, { caption: string }>;

const portType = (port: CatalogPort | undefined): string | undefined => {
	if (!port) return undefined;
	return Object.hasOwn(CONDUCTORS, port.type) ? port.type : 'OPEN';
};

export const portConductor = (port: CatalogPort | undefined): string | undefined => {
	const type = portType(port);
	return type ? CONDUCTORS[type]?.conductor : undefined;
};

const conductorRank = (kind: string): number => {
	const entry = Object.values(CONDUCTORS).find((candidate) => candidate.conductor === kind);
	return data.domainOrder.indexOf(entry?.domain ?? '') * data.conductorOrder.length + data.conductorOrder.indexOf(kind);
};

/** Whichever of two conductors a joined wire counts as. */
function dominantConductor(a: string, b: string): string {
	return conductorRank(b) < conductorRank(a) ? b : a;
}

const CHASSIS_ARCHETYPE = 'chassis-ground';

function isChassis(node: DiagramNode | undefined): boolean {
	return !!node && archetypeOf(node) === CHASSIS_ARCHETYPE;
}

/** What a wire carries, from its two ends. */
export function wireConductor(doc: DiagramDoc, wire: DiagramWire): string | undefined {
	const sourceNode = doc.nodes.find((node) => node.id === wire.sourceNodeId);
	const targetNode = doc.nodes.find((node) => node.id === wire.targetNodeId);
	const source = sourceNode?.ports.find((port) => port.id === wire.sourcePortId);
	const target = targetNode?.ports.find((port) => port.id === wire.targetPortId);
	const a = portConductor(source);
	const b = portConductor(target);
	const joined = a && b ? (a === b ? a : dominantConductor(a, b)) : (a ?? b);
	if (joined === 'EARTH') {
		const isChassisReturn = (port: CatalogPort | undefined, node: DiagramNode | undefined, other: CatalogPort | undefined): boolean =>
			portType(port) === 'GND' && portConductor(other) === 'DC-' && other?.role !== 'bus' && isChassis(node);
		if (isChassisReturn(source, sourceNode, target) || isChassisReturn(target, targetNode, source)) return 'DC-';
	}
	if (joined === 'PV+') {
		const types = [portType(source), portType(target)];
		if (types.includes('PV+') && types.includes('PV-')) return 'PV-';
	}
	return joined;
}

const COLOUR_NAMES = data.colourNames as Record<string, Record<string, string>>;

export function conductorColourName(kind: string, standard: string, dcNegativeBlack = false): string {
	const names = COLOUR_NAMES[standard] ?? (COLOUR_NAMES['iec'] as Record<string, string>);
	if (kind === 'DC-' && standard === 'abyc' && dcNegativeBlack) return 'Black';
	return names[kind] ?? '';
}

const namedColour = (colour: string): string => (/^#[0-9a-f]{6}$/i.test(colour) ? colour.toUpperCase() : 'Custom');

/** Follows the colour settings the drawing follows, so the two can't disagree. */
function wireColourName(doc: DiagramDoc, wire: ScheduleWire): string {
	if (wire.colorOverride) return namedColour(wire.colorOverride);
	const { wireColorStandard, dcNegativeColor, portColorOverrides } = getDiagramDefaults();
	const kind = wireConductor(doc, wire);
	const base = kind === 'PV+' ? 'DC+' : kind === 'PV-' ? 'DC-' : kind;
	const override = (kind && portColorOverrides[kind]) || (base && portColorOverrides[base]);
	return override ? namedColour(override) : conductorColourName(base ?? 'OPEN', wireColorStandard, dcNegativeColor === 'black');
}

const domainOf = (port: CatalogPort | undefined): string => {
	if (!port) return '';
	if (port.type === 'PV+' || port.type === 'PV-') return 'PV';
	const type = portType(port) ?? 'OPEN';
	switch (CONDUCTORS[type]?.domain) {
		case 'EARTH':
			return 'Earth';
		case 'AC':
			return 'AC';
		case 'SIGNAL':
		case 'DATA':
			return 'Signal';
		case 'DC':
			return 'DC';
		default:
			return '';
	}
};

function circuitType(run: CircuitRun | null, source: CatalogPort | undefined, target: CatalogPort | undefined): string {
	const a = domainOf(source);
	const b = domainOf(target);
	if (a === 'Earth' && b === 'Earth') return 'Earth';
	switch (run?.circuitKind) {
		case 'AC':
			return 'AC';
		case 'PV':
			return 'PV';
		case 'DC+':
		case 'DC-':
			return 'DC';
		case 'GND':
			return 'Earth';
	}
	for (const kind of ['AC', 'PV', 'Signal', 'DC']) {
		if (a === kind || b === kind) return kind;
	}
	return '';
}

// Port and part names ------------------------------------------------------------------------

const partName = (node: DiagramNode | undefined, fallback = 'Unknown'): string => {
	if (!node) return fallback;
	return node.label.trim() || node.componentId.trim() || node.type || fallback;
};

function portCaption(port: CatalogPort): string {
	const type = portType(port);
	const role = port.role && Object.hasOwn(ROLES, port.role) ? ROLES[port.role] : undefined;
	const numbered = type ? CONDUCTORS[type]?.numberedCaption : undefined;
	if (!role && numbered && port.ordinal != null) return `${numbered[0]} ${port.ordinal} ${numbered[1]}`;
	const ordinal = role && port.ordinal != null ? String(port.ordinal) : '';
	return [role?.caption, ordinal, type ? CONDUCTORS[type]?.caption : ''].filter(Boolean).join(' ');
}

export function portName(port: CatalogPort, node: DiagramNode): string {
	if (port.marking) return port.marking;
	if (portType(port) === 'GND' && isChassis(node)) return 'CHS';
	return portCaption(port);
}

function endName(node: DiagramNode | undefined, port: CatalogPort | undefined): string {
	const name = partName(node);
	if (!node || !port) return name;
	const label = portName(port, node);
	return label ? `${name} (${label})` : name;
}

const capabilitiesCache = new Map<string, Capabilities>();

export function capabilitiesOf(node: DiagramNode): Capabilities {
	const classified = typeof node.data['classifiedArchetype'] === 'string' ? node.data['classifiedArchetype'] : undefined;
	const id = node.componentId || node.type;
	const key = `${id}|${classified ?? ''}`;
	let found = capabilitiesCache.get(key);
	if (!found) {
		found = JSON.parse(scheduleEngine().component_capabilities(id, classified)) as Capabilities;
		capabilitiesCache.set(key, found);
	}
	return found;
}

function archetypeOf(node: DiagramNode): string | undefined {
	const classified = typeof node.data['classifiedArchetype'] === 'string' ? node.data['classifiedArchetype'] : undefined;
	return scheduleEngine().effective_archetype(node.componentId || node.type, classified) ?? undefined;
}

function isChargerBattery(node: DiagramNode | undefined, port: CatalogPort | undefined): boolean {
	if (port?.role !== 'bat' || !node) return false;
	const capabilities = capabilitiesOf(node);
	return !capabilities.isInverter && !!(capabilities.isChargeController || capabilities.isDCDCCharger || capabilities.isACDCCharger);
}

/** Which way current normally flows along a wire, and whether that's only ever one way. */
export function wireDirection(doc: DiagramDoc, wire: DiagramWire) {
	const sourceNode = doc.nodes.find((node) => node.id === wire.sourceNodeId);
	const targetNode = doc.nodes.find((node) => node.id === wire.targetNodeId);
	const source = sourceNode?.ports.find((port) => port.id === wire.sourcePortId);
	const target = targetNode?.ports.find((port) => port.id === wire.targetPortId);
	const givesOut = (node: DiagramNode | undefined, port: CatalogPort | undefined): number =>
		isChargerBattery(node, port) ? 2 : port?.role === 'out' || port?.role === 'load' ? 1 : 0;
	const takesIn = (port: CatalogPort | undefined): number => (port?.role === 'in' ? 1 : 0);
	const forward = givesOut(sourceNode, source) + takesIn(target);
	const backward = takesIn(source) + givesOut(targetNode, target);
	return backward > forward
		? { from: { node: targetNode, port: target }, to: { node: sourceNode, port: source }, oneWay: true }
		: { from: { node: sourceNode, port: source }, to: { node: targetNode, port: target }, oneWay: forward > backward };
}

// Terminations --------------------------------------------------------------------------------

export interface Termination {
	connectorType: string;
	studSize?: string;
	heatshrink?: string;
}

const COMPONENT_TERMINATIONS = data.componentTerminations as unknown as Record<string, Record<string, Record<string, Termination>>>;
const MODEL_TERMINATIONS = data.modelTerminations as unknown as Record<string, Record<string, Record<string, Termination[] | Record<string, Termination>>>>;
const DEFAULT_TERMINATIONS = data.defaultTerminations as Record<string, Termination>;
const FERRULE: Termination = { connectorType: 'ferrule', heatshrink: 'no' };

const portOrdinalOnSide = (node: DiagramNode, port: CatalogPort): number => {
	const onSide = node.ports.filter((candidate) => candidate.side === port.side);
	return onSide.indexOf(port);
};

/** A port's connector. A port's own setting wins, then its model, part and conductor. */
export function terminationOf(node: DiagramNode, port: CatalogPort): Termination {
	const index = portOrdinalOnSide(node, port);
	const position = (port as CatalogPort & { index?: number }).index ?? index;
	const model = node.modelId ? MODEL_TERMINATIONS[node.componentId]?.[node.modelId]?.[port.side] : undefined;
	const fromModel = model ? (model as Record<string, Termination>)[String(position)] : undefined;
	const part = COMPONENT_TERMINATIONS[node.componentId];
	const sideTable = part ? (part[port.side] ?? part['anySide']) : undefined;
	// Ports added beyond the catalogue's, such as more earth studs, count as the part's first.
	const fromPart = sideTable?.[String(position)] ?? (sideTable && Object.keys(sideTable).length === 1 ? sideTable['0'] : undefined);
	const type = portType(port);
	const fallback: Termination = port.type === 'PV+' || port.type === 'PV-' ? { connectorType: 'mc4', heatshrink: 'no' } : ((type ? DEFAULT_TERMINATIONS[type] : undefined) ?? FERRULE);
	const base = fromModel ?? fromPart ?? fallback;
	const own = port.termination as Termination | undefined;
	return own && (own.studSize || own.connectorType !== base.connectorType || own.heatshrink !== base.heatshrink) ? own : base;
}

const CONNECTOR_LABELS: Record<string, string> = {
	lug: 'Lug',
	ring: 'Ring',
	spade: 'Spade',
	fork: 'Fork',
	ferrule: 'Ferrule',
	butt: 'Butt',
	bullet: 'Bullet',
	piggyback: 'Piggyback',
	mc4: 'MC4',
	xt60: 'XT60',
	anderson: 'Anderson',
	camlock: 'Cam Lock',
	sae: 'SAE',
	other: 'Other',
	'Micro-C': 'Micro-C (NMEA 2000)',
	'Mini-C': 'Mini-C (NMEA 2000)'
};

export const connectorLabel = (type: string): string => CONNECTOR_LABELS[type] ?? type;
const STUDDED = new Set(['lug', 'ring', 'fork']);

export function studLabel(stud: string, imperial: boolean): string {
	const table = (imperial ? data.studImperial : data.studMetric) as Record<string, string>;
	return table[stud] ?? stud;
}

function terminationLabel(termination: Termination | null, imperial: boolean): string {
	if (!termination || termination.connectorType === 'none') return '';
	const parts = [connectorLabel(termination.connectorType)];
	if (STUDDED.has(termination.connectorType) && termination.studSize) parts.push(studLabel(termination.studSize, imperial));
	if (termination.heatshrink === 'yes') parts.push('HS');
	return parts.join(' ');
}

function wireTerminations(doc: DiagramDoc, wire: DiagramWire, imperial: boolean): string {
	if (wire.connectionType === 'direct') return '';
	const { from, to, oneWay } = wireDirection(doc, wire);
	const label = (end: { node: DiagramNode | undefined; port: CatalogPort | undefined }): string =>
		terminationLabel(end.node && end.port ? terminationOf(end.node, end.port) : null, imperial);
	const a = label(from);
	const b = label(to);
	if (a && b) return a === b ? a : `${a} ${oneWay ? '→' : '↔'} ${b}`;
	return a || b;
}

// Protection -----------------------------------------------------------------------------------

interface FuseSlot {
	slotId?: string;
	label?: string;
	amp?: string;
	style?: string;
	connectedNodeId?: string;
	groupedNodeIds?: string[];
	position?: number;
}

interface BoardDevice {
	id: string;
	type?: string;
	label?: string;
	ratedCurrent?: string;
	tripCurve?: string;
	rcdType?: string;
	residualCurrent?: string;
	poles?: string;
}

export type ProtectionSource =
	| { kind: 'node'; node: DiagramNode }
	| { kind: 'integrated-fuse'; node: DiagramNode }
	| { kind: 'slot'; node: DiagramNode; slot: FuseSlot; slotIndex: number }
	| { kind: 'consumer-unit-device'; node: DiagramNode; device: BoardDevice }
	| { kind: 'legacy-array'; node: DiagramNode; value: string };

const isEmptySlot = (slot: FuseSlot): boolean =>
	!slot.connectedNodeId && !slot.groupedNodeIds?.length && !String(slot.label ?? '').trim() && !String(slot.amp ?? '').trim();

export function protectionSources(nodes: DiagramNode[]): ProtectionSource[] {
	const sources: ProtectionSource[] = [];
	for (const node of nodes) {
		const capabilities = capabilitiesOf(node);
		const fuses = (node.data['fuses'] as (FuseSlot | null)[] | undefined) ?? [];
		fuses.forEach((slot, slotIndex) => {
			if (slot && !isEmptySlot(slot)) sources.push({ kind: 'slot', node, slot, slotIndex });
		});
		const devices = (node.data['consumerUnitDevices'] as BoardDevice[] | undefined) ?? [];
		for (const device of devices) sources.push({ kind: 'consumer-unit-device', node, device });
		if (fuses.length === 0) {
			for (const field of ['fuseRatings', 'bladeRatings']) {
				for (const value of (node.data[field] as string[] | undefined) ?? []) {
					if (value) sources.push({ kind: 'legacy-array', node, value });
				}
			}
		}
		if (capabilities.hasIntegratedMainFuse) sources.push({ kind: 'integrated-fuse', node });
		const isHolder = fuses.length > 0 || devices.length > 0 || capabilities.isFuseBox || capabilities.isFusedBusbar || capabilities.isLynxDistributor || capabilities.isACDistributionPanel;
		if ((capabilities.isDCFuseOrBreaker || capabilities.isInlineFuse || capabilities.isACProtection) && !isHolder) sources.push({ kind: 'node', node });
	}
	return sources;
}

function isAcSource(source: ProtectionSource): boolean {
	if (source.kind === 'consumer-unit-device') return true;
	const capabilities = capabilitiesOf(source.node);
	if (source.kind === 'slot' || source.kind === 'legacy-array') return !!capabilities.isACDistributionPanel && !capabilities.isFuseBox;
	return !!capabilities.isACProtection && !capabilities.isDCFuseOrBreaker;
}

const PROPERTY_ALIAS = /-\d+-[a-z0-9]+$/;

export function propertyValue(node: DiagramNode, id: string): string {
	const wanted = id.replace(PROPERTY_ALIAS, '');
	const found = (node.modelProperties ?? []).find((property) => property.id.replace(PROPERTY_ALIAS, '') === wanted);
	return String(found?.value ?? '').trim();
}

export function conceptProperty(node: DiagramNode, concept: string): string {
	const properties = node.modelProperties ?? [];
	const index = scheduleEngine().locate_property(JSON.stringify({ properties }), concept);
	return index === undefined || index === null ? '' : String(properties[index]?.value ?? '');
}

const PROPERTY_IDS = data.propertyIds as Record<string, string>;
const prop = (name: string): string => PROPERTY_IDS[name] as string;

const POLE_NAMES: Record<string, string> = { single: '1P', double: '2P', triple: '3P', quad: '4P', '1': '1P', '2': '2P', '3': '3P', '4': '4P', '1p': '1P', '2p': '2P', '3p': '3P', '4p': '4P', 'single pole': '1P', 'double pole': '2P', 'triple pole': '3P', 'four pole': '4P' };

export function polesLabel(value: string): string {
	const trimmed = value.trim();
	return POLE_NAMES[trimmed.toLowerCase()] ?? trimmed;
}

const FUSE_TYPES = data.fuseTypes as Record<string, { description: string }>;
const FAMILY_TYPES = data.familyTypes as Record<string, string[]>;
const COMPONENT_FAMILY_TYPES = data.componentFamilyTypes as Record<string, Record<string, string[]>>;
const FAMILY_LABELS = data.fuseFamilyLabels as Record<string, string>;
const ARCHETYPE_LABELS = data.archetypeLabels as Record<string, string>;
const DEVICE_LABELS = data.deviceLabels as Record<string, string>;
const STANDALONE = new Set(data.standaloneArchetypes);
const ELECTRONIC_TRIP = new Set(data.electronicTrip);
const ELECTRONIC_POSITIONS = data.electronicTripPositions as Record<string, number[]>;

const typesForFamily = (componentId: string | undefined, family: string | null): string[] =>
	family ? ((componentId ? COMPONENT_FAMILY_TYPES[componentId]?.[family] : undefined) ?? FAMILY_TYPES[family] ?? []) : [];

function slotFamily(doc: DiagramDoc, node: DiagramNode, slot: FuseSlot, position: number): string | null {
	const family = JSON.parse(scheduleEngine().slot_fuse_family(sessionFor(doc), node.id, JSON.stringify(slot.style ? [slot.style] : []), position)) as string | null;
	return family ?? null;
}

function deviceType(doc: DiagramDoc, source: ProtectionSource): string {
	if (source.kind === 'consumer-unit-device') return DEVICE_LABELS[source.device.type ?? ''] ?? 'Device';
	if (source.kind === 'integrated-fuse') return 'Built-in fuse / breaker';
	const archetype = archetypeOf(source.node);
	if (archetype && STANDALONE.has(archetype)) {
		const label = ARCHETYPE_LABELS[archetype];
		if (label) return label;
	}
	const { node } = source;
	if (source.kind === 'slot') {
		const position = source.slot.position ?? source.slotIndex + 1;
		if (ELECTRONIC_TRIP.has(node.componentId) || ELECTRONIC_POSITIONS[node.componentId]?.includes(position)) return 'Electronic trip';
		const family = slotFamily(doc, node, source.slot, position);
		const types = typesForFamily(node.componentId, family);
		const chosen = types.find((id) => id === source.slot.style) ?? types[0];
		const first = typesForFamily(undefined, family)[0];
		if (chosen && chosen !== first) return FUSE_TYPES[chosen]?.description ?? 'Fuse';
		return family ? (FAMILY_LABELS[family] ?? 'Fuse') : 'Fuse';
	}
	const description = JSON.parse(scheduleEngine().describe_node(engineNodeJson(node))) as NodeDescription;
	if (description.fuseFamily) return FAMILY_LABELS[description.fuseFamily] ?? 'Fuse';
	if (source.kind === 'legacy-array') return 'Fuse';
	return ARCHETYPE_LABELS[archetype ?? ''] ?? partName(node);
}

function rating(source: ProtectionSource): string {
	switch (source.kind) {
		case 'slot':
			return source.slot.amp ?? '';
		case 'legacy-array':
			return source.value;
		case 'consumer-unit-device':
			return source.device.ratedCurrent ?? '';
		case 'integrated-fuse':
			return propertyValue(source.node, prop('INTEGRATED_FUSE_RATING'));
		case 'node':
			return conceptProperty(source.node, 'fuse-rating');
	}
}

export interface ProtectionRow {
	key: string;
	id: string;
	domain: 'DC' | 'AC' | 'Isolation';
	location: string;
	protecting: string;
	cableProtected: string;
	deviceType: string;
	poles: string;
	rating: string;
	tripCurve: string;
	rcdType: string;
	residualCurrent: string;
	ratedVoltage: string;
	breakingCapacity: string;
	purpose: string;
	notes: string;
	nodeId: string;
}

interface RowOverride {
	tag?: string;
	location?: string;
	protecting?: string;
	interruptRating?: string;
	purpose?: string;
	notes?: string;
}

export const rowKey = (source: ProtectionSource): string => {
	switch (source.kind) {
		case 'slot':
			return `slot:${source.slot.slotId ?? `#${source.slotIndex}`}`;
		case 'consumer-unit-device':
			return `cud:${source.device.id}`;
		case 'integrated-fuse':
			return 'integrated';
		case 'legacy-array':
			return `legacy:${source.value}`;
		case 'node':
			return 'node';
	}
};

const rowOverride = (node: DiagramNode, key: string): RowOverride | undefined =>
	(node.data['scheduleRowOverrides'] as Record<string, RowOverride> | undefined)?.[key];

/** Cable numbers on the wires reaching a part, and between pairs of parts. */
class CableIndex {
	private readonly byNode = new Map<string, string[]>();
	private readonly byPair = new Map<string, string[]>();

	constructor(wires: DiagramWire[]) {
		for (const wire of wires) {
			if (wire.connectionType === 'direct') continue;
			const tag = wire.cableTag?.trim();
			if (!tag) continue;
			for (const nodeId of [wire.sourceNodeId, wire.targetNodeId]) this.add(this.byNode, nodeId, tag);
			this.add(this.byPair, this.pair(wire.sourceNodeId, wire.targetNodeId), tag);
		}
	}

	private pair = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

	private add(map: Map<string, string[]>, key: string, tag: string): void {
		const list = map.get(key);
		if (!list) map.set(key, [tag]);
		else if (!list.includes(tag)) list.push(tag);
	}

	incident = (nodeId: string): string[] => this.byNode.get(nodeId) ?? [];

	between = (a: string, b: string): string[] => this.byPair.get(this.pair(a, b)) ?? [];

	forSource(source: ProtectionSource): string[] {
		switch (source.kind) {
			case 'slot': {
				const { slot, node } = source;
				const others = slot.groupedNodeIds?.length ? slot.groupedNodeIds : slot.connectedNodeId ? [slot.connectedNodeId] : [];
				const tags: string[] = [];
				for (const other of others) {
					for (const tag of this.between(node.id, other)) if (!tags.includes(tag)) tags.push(tag);
				}
				return tags;
			}
			case 'node':
			case 'integrated-fuse':
				return this.incident(source.node.id);
			default:
				return [];
		}
	}
}

function neighbourNames(doc: DiagramDoc, nodeId: string): string[] {
	const names: string[] = [];
	for (const wire of doc.wires) {
		const other = wire.sourceNodeId === nodeId ? wire.targetNodeId : wire.targetNodeId === nodeId ? wire.sourceNodeId : null;
		if (!other) continue;
		const node = doc.nodes.find((candidate) => candidate.id === other);
		if (!node) continue;
		const name = partName(node);
		if (!names.includes(name)) names.push(name);
	}
	return names;
}

function protecting(doc: DiagramDoc, source: ProtectionSource): string {
	if (source.kind === 'consumer-unit-device') return source.device.label ?? '';
	if (source.kind === 'integrated-fuse') return `${source.node.label || 'Battery'} output`;
	if (source.kind === 'slot') {
		const { slot } = source;
		const others = slot.groupedNodeIds?.length ? slot.groupedNodeIds : slot.connectedNodeId ? [slot.connectedNodeId] : [];
		const names = others.flatMap((id) => {
			const node = doc.nodes.find((candidate) => candidate.id === id);
			return node ? [partName(node)] : [];
		});
		return names.length ? names.join(', ') : (slot.label ?? '');
	}
	if (source.kind === 'node') {
		const names = neighbourNames(doc, source.node.id);
		if (names.length) return names.join(' ↔ ');
	}
	return '';
}

function protectionRow(doc: DiagramDoc, source: ProtectionSource, index: number, prefix: string, cables: CableIndex, domain: 'DC' | 'AC'): ProtectionRow {
	const { node } = source;
	const key = rowKey(source);
	const override = rowOverride(node, key);
	const isDevice = source.kind === 'consumer-unit-device';
	const isLegacy = source.kind === 'legacy-array';
	const device = isDevice ? source.device : null;
	const poles = device ? (device.poles?.trim() ?? '') : isLegacy ? '' : propertyValue(node, prop('POLES'));
	return {
		key: `${domain.toLowerCase()}:${node.id}:${key}`,
		id: override?.tag || `${prefix}${index + 1}`,
		domain,
		location: override?.location ?? partName(node),
		protecting: override?.protecting ?? protecting(doc, source),
		cableProtected: cables.forSource(source).join(', '),
		deviceType: deviceType(doc, source),
		poles: polesLabel(poles),
		rating: rating(source),
		tripCurve: device ? (device.tripCurve ?? '') : isLegacy ? '' : propertyValue(node, prop('TRIP_CURVE')),
		rcdType: device ? (device.rcdType ?? '') : isLegacy ? '' : propertyValue(node, prop('RCD_TYPE')),
		residualCurrent: device ? (device.residualCurrent ?? '') : isLegacy ? '' : propertyValue(node, prop('RESIDUAL_CURRENT')),
		ratedVoltage: isDevice || isLegacy ? '' : propertyValue(node, prop('MAX_VOLTAGE')),
		breakingCapacity: override?.interruptRating ?? '',
		purpose: override?.purpose ?? '',
		notes: override?.notes ?? '',
		nodeId: node.id
	};
}

function isolationRows(doc: DiagramDoc, cables: CableIndex): ProtectionRow[] {
	const rows: ProtectionRow[] = [];
	for (const node of doc.nodes) {
		const capabilities = capabilitiesOf(node);
		if (!capabilities.isIsolationSwitch && !capabilities.isSelectorSwitch) continue;
		const override = rowOverride(node, 'node');
		const topology = JSON.parse(scheduleEngine().switch_topology(engineNodeJson(node)) || 'null') as SwitchTopology | null;
		const poles = propertyValue(node, prop('POLES'));
		const purpose = topology?.positions?.length ? topology.positions.map((position) => position.label).join(' · ') : capabilities.isIsolationSwitch ? 'Isolation' : '';
		rows.push({
			key: `iso:${node.id}:node`,
			id: override?.tag || `S${rows.length + 1}`,
			domain: 'Isolation',
			location: override?.location ?? partName(node),
			protecting: override?.protecting ?? neighbourNames(doc, node.id).join(' ↔ '),
			cableProtected: cables.incident(node.id).join(', '),
			deviceType: topology?.label ?? partName(node),
			poles: polesLabel(poles),
			rating: conceptProperty(node, 'device-ceiling'),
			tripCurve: '',
			rcdType: '',
			residualCurrent: '',
			ratedVoltage: propertyValue(node, prop('MAX_VOLTAGE')),
			breakingCapacity: '',
			purpose: override?.purpose ?? purpose,
			notes: override?.notes ?? '',
			nodeId: node.id
		});
	}
	return rows;
}

// Cables ---------------------------------------------------------------------------------------

export interface CableRow {
	key: string;
	id: string;
	circuit: string;
	circuitType: string;
	voltage: number | null;
	from: string;
	to: string;
	function: string;
	sizeMm2: number | null;
	sizeDisplay: string;
	parallelCount: number;
	colour: string;
	cableType: string;
	lengthM: number | null;
	runLengthM: number | null;
	/** What the cables in the run add up to, when each has a length of its own. */
	segmentsSumM: number | null;
	currentA: number | null;
	/** Where that current came from, in words. */
	currentSource: string;
	voltageDropPercent: number | null;
	fuseBreaker: string;
	terminations: string;
	bundle: string;
	notes: string;
	isAutoSized: boolean;
	isUnderSized: boolean;
	issueCount: number;
}

const toMetres = (value: number | undefined, unit: string | undefined): number | null => {
	if (typeof value !== 'number' || !Number.isFinite(value)) return null;
	switch (unit ?? 'm') {
		case 'cm':
			return value / 100;
		case 'inch':
			return (value * 2.54) / 100;
		case 'feet':
			return (value * 30.48) / 100;
		default:
			return value;
	}
};

function runLength(wires: ScheduleWire[]): number | null {
	for (const wire of wires) {
		if (typeof wire.circuitRunLength === 'number' && wire.circuitRunLength > 0) return toMetres(wire.circuitRunLength, wire.circuitRunLengthUnit ?? 'cm');
	}
	return null;
}

function bundleNames(wires: ScheduleWire[]): Map<string, string> {
	const named = new Map<string, string>();
	for (const wire of wires) {
		const name = wire.bundleId ? (wire.bundleSpec as { name?: string } | undefined)?.name?.trim() : undefined;
		if (wire.bundleId && name) named.set(wire.bundleId, name);
	}
	const names = new Map<string, string>();
	for (const wire of wires) {
		const id = wire.bundleId;
		if (!id || names.has(id)) continue;
		const name = named.get(id);
		if (name) {
			names.set(id, name);
			continue;
		}
		const index = names.size;
		const letters = index < 26 ? String.fromCharCode(65 + index) : `${String.fromCharCode(65 + Math.floor(index / 26) - 1)}${String.fromCharCode(65 + (index % 26))}`;
		names.set(id, `Loom ${letters}`);
	}
	return names;
}

const amps = (value: string): number | null => {
	const match = /^\s*(\d+(?:\.\d+)?)\s*a\b/i.exec(value);
	return match ? Number.parseFloat(match[1] as string) : null;
};

function runNodes(run: CircuitRun | null, wires: DiagramWire[]): Set<string> {
	const nodes = new Set<string>();
	if (!run) return nodes;
	const ids = new Set(run.wireIds);
	for (const wire of wires) {
		if (ids.has(wire.id)) {
			nodes.add(wire.sourceNodeId);
			nodes.add(wire.targetNodeId);
		}
	}
	return nodes;
}

export const isProtectiveEarth = (doc: DiagramDoc, wire: DiagramWire): boolean => {
	const end = (nodeId: string, portId: string): CatalogPort | undefined =>
		doc.nodes.find((node) => node.id === nodeId)?.ports.find((port) => port.id === portId);
	return domainOf(end(wire.sourceNodeId, wire.sourcePortId)) === 'Earth' || domainOf(end(wire.targetNodeId, wire.targetPortId)) === 'Earth';
};

function wireSizing(doc: DiagramDoc, wire: DiagramWire): Sizing | null {
	if (wire.connectionType === 'direct') return null;
	try {
		const shouldSize = (getEngine() as unknown as { should_auto_size_wire(handle: number, wireId: string): boolean }).should_auto_size_wire(sessionFor(doc), wire.id);
		return shouldSize ? (sizeWire(doc, wire.id) as Sizing) : null;
	} catch {
		return null;
	}
}

function wireVoltage(handle: number, wireId: string, systemVoltage: number): number | null {
	try {
		const answer = JSON.parse(scheduleEngine().get_effective_voltage_for_wire(handle, wireId, systemVoltage)) as { voltage?: number | null };
		return answer.voltage ?? null;
	} catch {
		return null;
	}
}

export interface Schedules {
	cables: CableRow[];
	dcProtection: ProtectionRow[];
	acProtection: ProtectionRow[];
	isolation: ProtectionRow[];
}

export interface ScheduleOptions {
	units?: ScheduleUnits;
}

/** Every row of the three schedules. Slow enough to compute only when one's asked for. */
export function buildSchedules(doc: DiagramDoc, options: ScheduleOptions = {}): Schedules {
	const units = options.units ?? scheduleUnits(getDiagramDefaults().unitSystem === 'imperial' ? 'imperial' : 'metric');
	const cables = new CableIndex(doc.wires);
	const sources = protectionSources(doc.nodes);
	const dc = sources.filter((source) => !isAcSource(source)).map((source, index) => protectionRow(doc, source, index, 'P', cables, 'DC'));
	const ac = sources.filter(isAcSource).map((source, index) => protectionRow(doc, source, index, 'A', cables, 'AC'));
	const isolation = isolationRows(doc, cables);

	const devicesByNode = new Map<string, { type: string; amps: number | null; id: string; nodeId: string }[]>();
	for (const row of [...dc, ...ac]) {
		const list = devicesByNode.get(row.nodeId) ?? [];
		list.push({ type: row.deviceType, amps: amps(row.rating), id: row.id, nodeId: row.nodeId });
		devicesByNode.set(row.nodeId, list);
	}

	const engine = scheduleEngine();
	const handle = doc.wires.length > 0 ? sessionFor(doc) : 0;
	const runs = traceCircuits(doc);
	const settings = sizingSettings(doc);
	const issues = validateDiagram(doc);
	const acVoltage = doc.wires.length > 0 ? engine.get_ac_voltage(handle) : 0;
	const allWires = doc.wires as ScheduleWire[];
	const wires = allWires.filter((wire) => wire.connectionType !== 'direct');
	const looms = bundleNames(allWires);

	const rows = wires.map((wire): CableRow => {
		const sizing = wireSizing(doc, wire);
		const { from, to } = wireDirection(doc, wire);
		const run = runs.find((candidate) => candidate.wireIds.includes(wire.id)) ?? null;
		const earth = isProtectiveEarth(doc, wire);
		const source = doc.nodes.find((node) => node.id === wire.sourceNodeId)?.ports.find((port) => port.id === wire.sourcePortId);
		const target = doc.nodes.find((node) => node.id === wire.targetNodeId)?.ports.find((port) => port.id === wire.targetPortId);
		const type = circuitType(run, source, target);
		const voltage = type === 'AC' ? acVoltage || null : wireVoltage(handle, wire.id, settings.systemVoltage);
		const unit = wire.wireSizeUnit ?? units.sizeUnit;
		const areaMm2 = wire.wireSize ? (engine.wire_area_mm2(wire.wireSize, undefined, wire.wireSizeUnit) ?? null) : null;
		const display = areaMm2 === null ? '' : engine.format_wire_size(areaMm2, unit);
		const runWireIds = run ? run.wireIds : [wire.id];
		const runWires = runWireIds.flatMap((id) => {
			const found = allWires.find((candidate) => candidate.id === id);
			return found ? [found] : [];
		});
		const isOnlySegment = runWires.length <= 1;
		const ownLength = toMetres(wire.wireLength, wire.wireLengthUnit ?? 'm');
		const totalRun = runLength(runWires);
		const nearDevice = (): { type: string; id: string } | null => {
			const rated = sizing?.rawFuseRating;
			if (!rated) return null;
			for (const nodeId of runNodes(run, allWires)) {
				for (const device of devicesByNode.get(nodeId) ?? []) {
					if (device.amps !== null && Math.abs(device.amps - rated) < 0.001) return device;
				}
			}
			return null;
		};
		const device = earth ? null : nearDevice();
		const derivedFuse = !earth && sizing?.rawFuseRating ? `${sizing.rawFuseRating}A${device?.type ? ` ${device.type}` : ''}${device?.id ? ` (${device.id})` : ''}` : '';
		return {
			key: wire.id,
			id: wire.cableTag?.trim() ?? '',
			circuit: type,
			circuitType: type,
			voltage,
			from: wire.scheduleFrom?.trim() || endName(from.node, from.port),
			to: wire.scheduleTo?.trim() || endName(to.node, to.port),
			function: wire.scheduleFunction?.trim() || (run?.description ?? ''),
			sizeMm2: areaMm2,
			sizeDisplay: display,
			parallelCount: engine.effective_parallel_count(handle, wire.id),
			colour: wire.scheduleColour?.trim() || wireColourName(doc, wire),
			cableType: wire.scheduleCableType?.trim() ?? '',
			lengthM: ownLength ?? (isOnlySegment ? totalRun : null),
			runLengthM: totalRun ?? (isOnlySegment ? ownLength : null),
			segmentsSumM: runWires.reduce<number | null>((sum, member) => {
				const length = toMetres(member.wireLength, member.wireLengthUnit ?? 'm');
				if (sum === null || length === null || (!isOnlySegment && isMirroredLength(member))) return null;
				return sum + length;
			}, runWires.length > 0 ? 0 : null),
			currentA: wire.scheduleMaxCurrentA ?? (earth ? null : (sizing?.currentAmps ?? null)),
			currentSource: sizing?.currentSource ? currentSourceLabel(sizing.currentSource) : '',
			voltageDropPercent: sizing?.voltageDropPercent ?? null,
			fuseBreaker: wire.scheduleFuse?.trim() || derivedFuse,
			terminations: wireTerminations(doc, wire, units.imperial),
			bundle: wire.bundleId ? (looms.get(wire.bundleId) ?? '') : '',
			notes: [wire.scheduleRoute?.trim(), wire.scheduleNotes?.trim()].filter(Boolean).join(' · '),
			isAutoSized: wire.isAutoSized !== false,
			isUnderSized: sizing?.isUnderSized ?? false,
			issueCount: issues.filter((issue) => (issue as { relatedWireIds?: string[] }).relatedWireIds?.includes(wire.id)).length
		};
	});
	return { cables: rows, dcProtection: dc, acProtection: ac, isolation };
}

export const allProtection = (schedules: Schedules): ProtectionRow[] => [...schedules.dcProtection, ...schedules.acProtection, ...schedules.isolation];

