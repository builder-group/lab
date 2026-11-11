import { componentTables, type CatalogModel, type CatalogPort, type ModelProperty, type PaletteEntry } from '@/modules/catalog';
import { portAnchor, rerouteAround } from '@/modules/engine';
import { assignCableTags, snapToGrid, withModel } from './operations';
import { syncPanelTerminals } from './panel';
import type { DiagramDoc, DiagramNode, DiagramWire, NodeData, Point } from './types';

export const portTypeNames = Object.keys(componentTables.portTypes);
type PortTypeInfo = { domain: string; conductor: string; roles: string[]; label: string; meaning: string; numberedCaption: unknown };
const PORT_TYPES = componentTables.portTypes as unknown as Record<string, PortTypeInfo>;
export const portTypeInfo = (type: string): PortTypeInfo | undefined => PORT_TYPES[type];
export const rolesForPortType = (type: string): string[] => PORT_TYPES[type]?.roles ?? [];

/** The conductor type a port has, or null for a custom port, which has none. */
export const portKind = (port: CatalogPort): string | null => (port.custom ? null : port.type);

/** What a port is called on the drawing: its own name, else its marking. */
export const portName = (port: CatalogPort): string => port.label ?? port.marking ?? (port.custom?.name ?? port.type);

/** Whether a port can show a way or position number (`palette` ot). */
export function portTakesNumber(port: CatalogPort): boolean {
	if (port.custom) return false;
	if (port.role) return port.role !== 'bus';
	return PORT_TYPES[port.type]?.numberedCaption !== null && PORT_TYPES[port.type]?.numberedCaption !== undefined;
}

/** Merges fields into a node's data. A field set to undefined is removed. */
export function setNodeData(doc: DiagramDoc, nodeId: string, patch: Record<string, unknown>): DiagramDoc {
	return {
		...doc,
		nodes: doc.nodes.map((node) => {
			if (node.id !== nodeId) return node;
			const merged: NodeData = { ...node.data, ...patch };
			for (const [key, value] of Object.entries(patch)) if (value === undefined) delete merged[key];
			return { ...node, data: merged };
		})
	};
}

export const SIZE_LIMITS = { min: 10, max: 4000, minScale: 0.5, maxScale: 4.5, exactMaxScale: 10 };
export const SIZE_STEPS = [
	{ key: 'XS', scale: 0.5 },
	{ key: 'S', scale: 1 },
	{ key: 'M', scale: 2 },
	{ key: 'L', scale: 3 },
	{ key: 'XL', scale: 4.5 }
];

export function setNodeSize(doc: DiagramDoc, nodeId: string, width: number, height: number): DiagramDoc {
	const clamp = (value: number) => Math.max(SIZE_LIMITS.min, Math.min(SIZE_LIMITS.max, Math.round(value)));
	const resized = { ...doc, nodes: doc.nodes.map((node) => (node.id === nodeId ? syncPanelTerminals({ ...node, width: clamp(width), height: clamp(height) }, doc.wires) : node)) };
	return rerouteAround(resized, [nodeId]);
}

// Ports ----------------------------------------------------------------------

function spread(ports: CatalogPort[], sides: CatalogPort['side'][]): CatalogPort[] {
	return ports.map((port) => {
		if (!sides.includes(port.side)) return port;
		const onSide = ports.filter((other) => other.side === port.side);
		return { ...port, offset: (onSide.indexOf(port) + 1) / (onSide.length + 1) };
	});
}

/** Replaces a node's ports. Wires on a port that's gone are removed, and the rest are rerouted. */
export function setNodePorts(doc: DiagramDoc, nodeId: string, ports: CatalogPort[]): DiagramDoc {
	const kept = new Set(ports.map((port) => port.id));
	const nodes = doc.nodes.map((node) => (node.id === nodeId ? { ...node, ports } : node));
	const wires = doc.wires.filter(
		(wire) => (wire.sourceNodeId !== nodeId || kept.has(wire.sourcePortId)) && (wire.targetNodeId !== nodeId || kept.has(wire.targetPortId))
	);
	return rerouteAround({ ...doc, nodes, wires }, [nodeId]);
}

export function addPortOnSide(node: DiagramNode, side: CatalogPort['side']): CatalogPort[] {
	return spread([...node.ports, { id: crypto.randomUUID(), type: 'OPEN', side, offset: 0.5 }], [side]);
}

export function removePort(node: DiagramNode, portId: string): CatalogPort[] {
	const port = node.ports.find((candidate) => candidate.id === portId);
	return port ? spread(node.ports.filter((candidate) => candidate !== port), [port.side]) : node.ports;
}

const EVEN_SPACING_TOLERANCE = 0.001;

function isEvenlySpaced(ports: CatalogPort[], side: CatalogPort['side']): boolean {
	const onSide = ports.filter((port) => port.side === side);
	return onSide.every((port, index) => Math.abs(port.offset - (index + 1) / (onSide.length + 1)) < EVEN_SPACING_TOLERANCE);
}

/**
 * Moves a port to a position on a side, as dragging its row does. A side that was evenly spaced
 * stays so. Ports placed on a part's artwork keep their spot,
 * so a drop that changes nothing can't pull a terminal off its drawing.
 */
export function movePortInList(node: DiagramNode, portId: string, side: CatalogPort['side'], index: number): CatalogPort[] {
	const port = node.ports.find((candidate) => candidate.id === portId);
	if (!port) return node.ports;
	const rest = node.ports.filter((candidate) => candidate !== port);
	const onSide = rest.filter((candidate) => candidate.side === side);
	const before = onSide[Math.max(0, Math.min(index, onSide.length))];
	const position = before ? rest.indexOf(before) : rest.length;
	if (port.side === side && node.ports.indexOf(port) === position) return node.ports;
	const { local: _local, ...kept } = port;
	const moved = [...rest.slice(0, position), port.side === side ? port : { ...kept, side }, ...rest.slice(position)];
	return spread(moved, [side, port.side].filter((changed) => isEvenlySpaced(node.ports, changed)));
}

/** A new type keeps the role only if that type takes it (`palette` it). */
export function withPortType(port: CatalogPort, type: string): CatalogPort {
	const { custom: _custom, role, ...rest } = port;
	return { ...rest, type, ...(role && rolesForPortType(type).includes(role) ? { role } : {}) };
}

export function withCustomPortType(port: CatalogPort, custom: { id: string; name: string; color: string }): CatalogPort {
	const { role: _role, ...rest } = port;
	return { ...rest, type: 'OPEN', custom: { id: custom.id, name: custom.name, color: custom.color } };
}

export function withPortRole(port: CatalogPort, role: string | undefined): CatalogPort {
	const { role: _role, ...rest } = port;
	return role && rolesForPortType(port.type).includes(role) ? { ...rest, role } : rest;
}

export function withPortOrdinal(port: CatalogPort, ordinal: number | undefined): CatalogPort {
	const { ordinal: _ordinal, ...rest } = port;
	return ordinal === undefined ? rest : { ...rest, ordinal };
}

export function withPortLabel(port: CatalogPort, label: string): CatalogPort {
	const { label: _label, ...rest } = port;
	return label ? { ...rest, label } : rest;
}

/** Propagates an edited custom port type to every port using it. */
export function refreshCustomPortType(doc: DiagramDoc, custom: { id: string; name: string; color: string }): DiagramDoc {
	let changed = false;
	const nodes = doc.nodes.map((node) => {
		if (!node.ports.some((port) => port.custom?.id === custom.id)) return node;
		changed = true;
		return { ...node, ports: node.ports.map((port) => (port.custom?.id === custom.id ? { ...port, custom: { ...custom } } : port)) };
	});
	return changed ? { ...doc, nodes } : doc;
}

// Polarity ------------------------------------------------------------------

const POLARITY_PORTS: Record<string, string> = { 'dc+': 'DC+', 'dc-': 'DC-', 'pv+': 'PV+', 'pv-': 'PV-', 'ac-n': 'N', pe: 'PE', pos: 'DC+', neg: 'DC-' };
const BAR_POLARITIES = [
	{ value: 'dc+', label: 'DC+' },
	{ value: 'dc-', label: 'DC-' },
	{ value: 'pv+', label: 'PV+' },
	{ value: 'pv-', label: 'PV-' },
	{ value: 'ac-n', label: 'AC N' },
	{ value: 'pe', label: 'PE' }
];
const POST_POLARITIES = [
	{ value: 'pos', label: 'Positive' },
	{ value: 'neg', label: 'Negative' }
];
const BLOCK_POLARITIES = BAR_POLARITIES.slice(0, 2);

/** The polarities a busbar or post takes, or null for parts that have none to switch. */
export function polarityOptions(node: DiagramNode): { value: string; label: string }[] | null {
	switch (node.componentId) {
		case 'blue-sea-powerbar':
			return BAR_POLARITIES;
		case 'blue-sea-powerpost':
		case 'blue-sea-powerpost-pos':
		case 'blue-sea-powerpost-neg':
		case 'blue-sea-maxibus':
		case 'blue-sea-maxibus-pos':
		case 'blue-sea-maxibus-neg':
			return POST_POLARITIES;
		case 'mersen-fspdb':
			return BLOCK_POLARITIES;
		default:
			return null;
	}
}

export function currentPolarity(node: DiagramNode): string {
	const stored = node.data['polarity'];
	if (typeof stored === 'string') return stored;
	if (node.componentId.endsWith('-neg')) return 'neg';
	return polarityOptions(node)?.[0]?.value ?? 'pos';
}

/** Switches polarity. Every port takes the new type, and a wire that no longer fits is removed. */
export function setPolarity(doc: DiagramDoc, nodeId: string, polarity: string): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	const type = POLARITY_PORTS[polarity];
	if (!node || !type) return doc;
	const ports = node.ports.map((port) => {
		const roles = rolesForPortType(type);
		const role = port.role && roles.includes(port.role) ? port.role : roles.includes('bus') ? 'bus' : undefined;
		const { role: _role, custom: _custom, ...rest } = port;
		return { ...rest, type, ...(role ? { role } : {}) };
	});
	const updated = { ...node, ports, data: { ...node.data, polarity } };
	return rerouteAround({ ...doc, nodes: doc.nodes.map((candidate) => (candidate.id === nodeId ? updated : candidate)) }, [nodeId]);
}

// Properties -----------------------------------------------------------------

export const propertyBase = (id: string): string => id.replace(/-\d+-[a-z0-9]+$/, '');

const numberIn = (value: unknown): number => Number.parseFloat(String(value ?? '').replace(/[^\d.-]/g, ''));

const matches = (property: ModelProperty, ids: string[], words: string[]): boolean => {
	const name = property.name.toLowerCase();
	return ids.includes(propertyBase(property.id)) || words.some((word) => name.includes(word));
};

const POWER_FACTOR = 0.8;
const NEUTRAL_EARTH_BOND = 'neutral-earth-bond';
const PANEL_DERIVED_IDS = ['voc', 'vmp', 'imp', 'isc', 'max-series-fuse'];
const PANEL_DERIVED_WORDS = ['open-circuit voltage', 'open circuit voltage', 'max power voltage', 'max power current', 'short-circuit current', 'short circuit current', 'max series fuse'];

export const isBondProperty = (property: ModelProperty): boolean => propertyBase(property.id) === NEUTRAL_EARTH_BOND;

/** A bare number typed over "45 W" means 120 W: the unit lives in a control of its own. */
export function sameUnitAs(before: string, typed: string): string {
	const unit = /^\s*-?[\d.,]+(\s*[^\d\s.,-].*)$/.exec(before)?.[1];
	return unit && /^\s*-?[\d.,]+\s*$/.test(typed) ? `${typed.trim()}${unit}` : typed;
}

/**
 * Edits a property and keeps what depends on it right: rated current follows power,
 * a panel's datasheet figures clear when its wattage changes, a changed figure unlinks the model.
 */
export function updateProperty(node: DiagramNode, propertyId: string, patch: Partial<ModelProperty>): Partial<DiagramNode> {
	const properties = node.modelProperties ?? [];
	const edited = properties.find((property) => property.id === propertyId);
	if (!edited) return {};
	const valueChanged = patch.value !== undefined && String(edited.value) !== String(patch.value);
	let next = properties.map((property) => (property.id === propertyId ? { ...property, ...patch, ...(valueChanged ? { userEdited: true } : {}) } : property));
	const update: Partial<DiagramNode> = {};
	const base = propertyBase(edited.id);
	if (patch.value !== undefined) {
		const isPower = base === 'rated-power' || base === 'wattage' || matches(edited, [], ['rated power', 'wattage']);
		if (isPower) {
			const watts = numberIn(patch.value);
			const voltage = numberIn(next.find((property) => matches(property, ['ac-input-voltage', 'rated-voltage', 'nominal-voltage', 'input-voltage'], ['ac input voltage', 'rated voltage', 'nominal voltage']))?.value);
			if (watts > 0 && voltage > 0) {
				const amps = watts / voltage;
				const rounded = amps >= 10 ? Math.round(amps) : Math.round(amps * 10) / 10;
				next = next.map((property) => (matches(property, ['rated-current'], ['rated current', 'full load amps']) && !property.userEdited && property.id !== propertyId ? { ...property, value: `${rounded} A` } : property));
			}
			const isPanel = node.componentId.includes('panel') || node.componentId.includes('solar');
			if (isPanel && valueChanged) {
				next = next.map((property) => (property.id !== propertyId && matches(property, PANEL_DERIVED_IDS, PANEL_DERIVED_WORDS) ? { ...property, value: '' } : property));
			}
		}
		const isApparent = base === 'apparent-power' || edited.name.toLowerCase().includes('apparent');
		const isInverterPower = !isApparent && (base === 'inverter-power' || base === 'continuous-power');
		const amount = numberIn(patch.value);
		if (amount > 0 && (isApparent || isInverterPower)) {
			next = next.map((property) => {
				if (property.id === propertyId) return property;
				const otherApparent = propertyBase(property.id) === 'apparent-power';
				const otherPower = ['inverter-power', 'continuous-power'].includes(propertyBase(property.id));
				if (isInverterPower && otherApparent) return { ...property, value: `${Math.round(amount / POWER_FACTOR)} VA` };
				if (isApparent && otherPower) return { ...property, value: `${Math.round(amount * POWER_FACTOR)} W` };
				return property;
			});
		}
		if (node.modelId && edited.isDefault !== false && valueChanged) {
			update.modelId = undefined;
			if (node.subtitle) update.subtitle = undefined;
		}
		const isRating = base === 'rated-current' || base === 'rating' || edited.name.toLowerCase() === 'rated current';
		if (isRating) {
			const text = String(patch.value).trim();
			const { rating: _rating, ...others } = node.data as NodeData & { rating?: unknown };
			update.data = text ? { ...others, rating: text } : others;
			if (String(edited.value).trim() !== text) {
				next = next.map((property) =>
					property.id === propertyId
						? { ...property, calculationInfo: { ...((property.calculationInfo as object | undefined) ?? { ratedCurrent: 0, calculatedMin: 0, source: 'Manual entry' }), wasAutoSized: false, userOverride: true } }
						: property
				);
			}
		}
	}
	update.modelProperties = next;
	return update;
}

export function newProperty(name = ''): ModelProperty {
	return { id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, value: '', visible: name !== '', isDefault: false };
}

/** Records someone's own answer on whether a part bonds neutral to earth, or clears it to the maker's. */
export function setNeutralEarthBond(node: DiagramNode, bonds: boolean, makerSays: boolean): ModelProperty[] {
	const others = (node.modelProperties ?? []).filter((property) => !isBondProperty(property));
	if (bonds === makerSays) return others;
	return [
		...others,
		{ id: `${NEUTRAL_EARTH_BOND}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: 'Neutral-Earth Bond', value: bonds ? 'Yes' : 'No', visible: false, isDefault: false, userEdited: true }
	];
}

// Replace --------------------------------------------------------------------

const ORPHAN_PENALTY = -400;

interface WireGroup {
	oldPortId: string;
	wireIds: string[];
	direction: Point;
	carries: string | null;
	role?: string | undefined;
}

const domainOf = (type: string): string => {
	if (type === 'OPEN') return 'ANY';
	if (type === 'PV+' || type === 'PV-') return 'PV';
	if (type === 'PE') return 'AC';
	const domain = PORT_TYPES[type]?.domain;
	return domain === 'DATA' ? type : (domain ?? 'ANY');
};

function compatibilityScore(carries: string | null, role: string | undefined, port: CatalogPort): number {
	const portType = port.custom ? null : port.type;
	let score: number;
	if (carries === portType) score = 100;
	else if (portType === 'OPEN' || carries === 'OPEN') score = 60;
	else if (carries && portType && domainOf(carries) === 'AC' && domainOf(portType) === 'AC' && PORT_TYPES[carries]?.conductor !== PORT_TYPES[portType]?.conductor) score = -1000;
	else if (carries && portType && domainOf(carries) === domainOf(portType)) score = 30;
	else score = -1000;
	if (role && port.role) score += role === port.role ? 150 : -150;
	return score;
}

/**
 * Which new port each wired old port moves to, by what it carries and which way its
 * wire leaves. Wires with no sensible home are reported as orphans.
 */
export function assignPorts(doc: DiagramDoc, oldNode: DiagramNode, newNode: DiagramNode, allowOrphans = true): { assignments: Map<string, string>; orphans: string[]; total: number } {
	const center = { x: newNode.x + newNode.width / 2, y: newNode.y + newNode.height / 2 };
	const groups = new Map<string, WireGroup>();
	for (const wire of doc.wires) {
		const isSource = wire.sourceNodeId === oldNode.id;
		if (!isSource && wire.targetNodeId !== oldNode.id) continue;
		const portId = isSource ? wire.sourcePortId : wire.targetPortId;
		const near = isSource ? wire.midpoints[0] : wire.midpoints[wire.midpoints.length - 1];
		let target: Point | undefined = near;
		if (!target) {
			const otherNode = doc.nodes.find((node) => node.id === (isSource ? wire.targetNodeId : wire.sourceNodeId));
			const otherPort = otherNode?.ports.find((port) => port.id === (isSource ? wire.targetPortId : wire.sourcePortId));
			if (otherNode && otherPort) target = portAnchor(otherNode, otherPort).point;
		}
		const dx = (target?.x ?? center.x) - center.x;
		const dy = (target?.y ?? center.y) - center.y;
		const length = Math.hypot(dx, dy) || 1;
		const group = groups.get(portId);
		const port = oldNode.ports.find((candidate) => candidate.id === portId);
		if (group) {
			group.wireIds.push(wire.id);
			group.direction = { x: group.direction.x + dx / length, y: group.direction.y + dy / length };
		} else {
			groups.set(portId, { oldPortId: portId, wireIds: [wire.id], direction: { x: dx / length, y: dy / length }, carries: port ? portKind(port) : null, role: port?.role });
		}
	}
	const list = [...groups.values()];
	const toward = new Map(
		newNode.ports.map((port) => {
			const { point } = portAnchor(newNode, port);
			const dx = point.x - center.x;
			const dy = point.y - center.y;
			const length = Math.hypot(dx, dy) || 1;
			return [port.id, { x: dx / length, y: dy / length }];
		})
	);
	const score = (group: WireGroup, port: CatalogPort): number => {
		const direction = toward.get(port.id) ?? { x: 0, y: 0 };
		const length = Math.hypot(group.direction.x, group.direction.y) || 1;
		const dot = (group.direction.x / length) * direction.x + (group.direction.y / length) * direction.y;
		return compatibilityScore(group.carries, group.role, port) + 100 * dot + 40 * (1 - Math.abs(dot));
	};
	const assignments = new Map<string, string>();
	const orphans: string[] = [];
	let fit = 0;
	if (list.length > 0 && list.length <= 6 && newNode.ports.length <= 8) {
		let best = -Infinity;
		let bestPick: number[] = [];
		const used = newNode.ports.map(() => false);
		const pick: number[] = [];
		const visit = (index: number, total: number) => {
			if (index === list.length) {
				if (total > best) {
					best = total;
					bestPick = [...pick];
				}
				return;
			}
			const group = list[index] as WireGroup;
			newNode.ports.forEach((port, portIndex) => {
				if (used[portIndex]) return;
				used[portIndex] = true;
				pick[index] = portIndex;
				visit(index + 1, total + score(group, port));
				used[portIndex] = false;
			});
			if (!allowOrphans) return;
			pick[index] = -1;
			visit(index + 1, total + ORPHAN_PENALTY);
		};
		visit(0, 0);
		fit = best;
		list.forEach((group, index) => {
			const chosen = bestPick[index];
			if (chosen === undefined || chosen < 0) orphans.push(...group.wireIds);
			else assignments.set(group.oldPortId, (newNode.ports[chosen] as CatalogPort).id);
		});
	} else {
		const open = new Set(list);
		const taken = new Set<string>();
		while (open.size > 0) {
			let top: { group: WireGroup; port: CatalogPort; value: number } | null = null;
			for (const group of open) {
				for (const port of newNode.ports) {
					if (taken.has(port.id)) continue;
					const value = score(group, port);
					if (!top || value > top.value) top = { group, port, value };
				}
			}
			if (!top || (allowOrphans && top.value < ORPHAN_PENALTY)) break;
			assignments.set(top.group.oldPortId, top.port.id);
			fit += top.value;
			open.delete(top.group);
			taken.add(top.port.id);
		}
		for (const group of open) orphans.push(...group.wireIds);
		fit += open.size * ORPHAN_PENALTY;
	}
	// A lone negative terminal takes every negative, however the wires leave.
	const negatives = newNode.ports.filter((port) => !port.custom && port.type === 'DC-');
	if (negatives.length === 1) {
		for (const group of list) {
			if (group.carries !== 'DC-' || !group.wireIds.some((id) => orphans.includes(id))) continue;
			assignments.set(group.oldPortId, (negatives[0] as CatalogPort).id);
			for (const id of group.wireIds) orphans.splice(orphans.indexOf(id), 1);
		}
	}
	return { assignments, orphans, total: fit };
}

export interface ReplaceResult {
	doc: DiagramDoc;
	orphanedWireIds: string[];
	previousLabel: string;
	newLabel: string;
}

const KEPT_ON_REPLACE = ['rotation', 'flipHorizontal', 'flipVertical', 'locked', 'groupId', 'zIndex', 'labelOffset', 'labelPositionOverride', 'labelRotation', 'attachedToId'];

/**
 * Swaps a part for another in the same spot, keeping its wires where they still fit.
 * Label and orientation stay with the spot; a saved part brings its own data.
 */
export function replaceComponent(doc: DiagramDoc, nodeId: string, entry: PaletteEntry, model?: CatalogModel): ReplaceResult | null {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return null;
	const centerX = node.x + node.width / 2;
	const centerY = node.y + node.height / 2;
	const kept = Object.fromEntries(KEPT_ON_REPLACE.flatMap((key) => (node.data[key] !== undefined ? [[key, node.data[key]]] : [])));
	const base: DiagramNode = {
		id: node.id,
		componentId: entry.baseComponentId ?? entry.id,
		type: entry.type,
		label: entry.label,
		brand: entry.brand,
		hasModels: entry.hasModels,
		...((entry.category ?? entry.categories[0]) ? { category: entry.category ?? entry.categories[0] } : {}),
		...(entry.brandColor ? { brandColor: entry.brandColor } : {}),
		shape: entry.shape,
		x: snapToGrid(centerX - entry.width / 2),
		y: snapToGrid(centerY - entry.height / 2),
		width: entry.width,
		height: entry.height,
		// Fresh ids, so an old wire can't land on a new port by accident of naming.
		ports: entry.ports.map((port) => ({ ...port, id: crypto.randomUUID() })),
		data: { ...entry.data, ...kept },
		...(entry.properties ? { modelProperties: entry.properties.map((property) => ({ ...property })) } : {}),
		...(entry.modelId ? { modelId: entry.modelId } : {}),
		...(entry.subtitle ? { subtitle: entry.subtitle } : {}),
		...(entry.price ? { price: entry.price } : {}),
		...(entry.fusePrice ? { fusePrice: entry.fusePrice } : {})
	};
	const swapped = model ? { ...withModel(base, model), x: snapToGrid(centerX - (model.resolved?.width ?? base.width) / 2), y: snapToGrid(centerY - (model.resolved?.height ?? base.height) / 2) } : base;
	const trial = { ...doc, nodes: doc.nodes.map((candidate) => (candidate.id === nodeId ? swapped : candidate)) };
	const { assignments, orphans } = assignPorts(doc, node, swapped);
	const lost = new Set(orphans);
	const wires = doc.wires.flatMap((wire): DiagramWire[] => {
		if (lost.has(wire.id)) return [];
		let next = wire;
		if (wire.sourceNodeId === nodeId) {
			const portId = assignments.get(wire.sourcePortId);
			if (!portId) return [];
			next = { ...next, sourcePortId: portId, midpoints: [], routingMode: 'auto' };
		}
		if (wire.targetNodeId === nodeId) {
			const portId = assignments.get(wire.targetPortId);
			if (!portId) return [];
			next = { ...next, targetPortId: portId, midpoints: [], routingMode: 'auto' };
		}
		return [next];
	});
	return {
		doc: rerouteAround({ ...trial, wires: assignCableTags(wires) }, [nodeId]),
		orphanedWireIds: orphans,
		previousLabel: node.label,
		newLabel: swapped.label
	};
}

export interface SwapCandidate {
	entry: PaletteEntry;
	archetype: string;
	archetypeLabel: string;
	saved: boolean;
}

export function swapGroupFor(archetype: string | null | undefined) {
	if (!archetype || componentTables.swapHidden.includes(archetype)) return null;
	const group = componentTables.swapGroups.find((candidate) => candidate.archetypes.includes(archetype));
	if (group) return group;
	const labels = componentTables.archetypeLabels as Record<string, string>;
	return { id: archetype, label: labels[archetype] ?? 'Component', archetypes: [archetype] };
}

/** What a part can be swapped for: others of its kind, its own archetype first. */
export function swapCandidates(node: DiagramNode, palette: PaletteEntry[], archetypeOf: (id: string) => string | null | undefined): SwapCandidate[] {
	const current = (node.data['classifiedArchetype'] as string | undefined) ?? archetypeOf(node.componentId);
	const group = swapGroupFor(current);
	if (!group || ('fixed' in group && group.fixed)) return [];
	const labels = componentTables.archetypeLabels as Record<string, string>;
	const order = [...group.archetypes.filter((archetype) => archetype === current), ...group.archetypes.filter((archetype) => archetype !== current)];
	return order.flatMap((archetype) => {
		const label = labels[archetype] ?? archetype;
		const saved = palette.filter((entry) => entry.baseComponentId && entry.data['classifiedArchetype'] === archetype);
		const standard = palette.filter((entry) => !entry.baseComponentId && entry.id !== node.componentId && archetypeOf(entry.id) === archetype).sort((a, b) => a.id.localeCompare(b.id));
		return [...saved.map((entry) => ({ entry, archetype, archetypeLabel: label, saved: true })), ...standard.map((entry) => ({ entry, archetype, archetypeLabel: label, saved: false }))];
	});
}

const POWER_FIRST = ['rated-power', 'continuous-power', 'apparent-power'];

/**
 * Typed-in figures replace a model's. Power goes first, so what follows from it can be
 * overruled by a figure typed for that too. The part stops being linked to the range.
 */
export function applyOwnSpecs(node: DiagramNode, values: Record<string, string>): Partial<DiagramNode> {
	const changed = Object.entries(values)
		.filter(([id, value]) => String(node.modelProperties?.find((property) => property.id === id)?.value ?? '') !== value)
		.sort(([a], [b]) => Number(!POWER_FIRST.includes(a)) - Number(!POWER_FIRST.includes(b)));
	let working = node;
	for (const [id, value] of changed) working = { ...working, ...updateProperty(working, id, { value }) };
	const isBranded = !!node.brand && node.brand !== 'generic';
	const { modelId: _modelId, subtitle: _subtitle, ...rest } = working;
	const { data, modelProperties } = rest;
	return {
		data,
		...(modelProperties ? { modelProperties } : {}),
		modelId: undefined,
		subtitle: isBranded ? 'Custom specs' : undefined
	};
}

export { DEVICE_POLES, RCD_TYPES, TRIP_CURVES } from './board';
