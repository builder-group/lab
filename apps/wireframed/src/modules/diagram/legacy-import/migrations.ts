import type { PaletteEntry } from '@/modules/catalog';
import type { DiagramNode } from '../types';
import { fixFuseBodySize, fixLynxTerminals, fixOldGeometry, type GeometryFixes, type OldWire } from './geometry-fixes';
import oldParts from './old-parts.json';
import { splitOldPlugs } from './plug-split';
import distributorData from './distributor-ports.json';
import data from './migration-data.json';

/**
 * Load-time fixes for old drawings, which work on the file as it was written. Each changes what a
 * part is, or what its figures mean. Fixes to artwork proportions and terminal spots are in
 * `geometry-fixes`.
 */

const PORT_NAMES = oldParts.portNames as unknown as { roles: Record<string, string>; types: Record<string, { caption: string; numberedCaption: [string, string] | null }> };

interface OldPort {
	id: string;
	type?: string;
	role?: string;
	label?: string;
	marking?: string;
	custom?: unknown;
	placement?: { side?: string; offset?: number };
	[key: string]: unknown;
}

interface OldProperty {
	id: string;
	name?: string;
	value?: unknown;
	userEdited?: boolean;
	[key: string]: unknown;
}

export interface OldNode {
	id: string;
	type: string;
	ports?: OldPort[];
	data?: Record<string, unknown>;
	[key: string]: unknown;
}

type Tables = typeof data;
const SWITCHES = data.switches as Record<string, Tables['switches'][keyof Tables['switches']]>;
const BCDC = data.bcdcModels as Record<string, { componentId: string; model: string }>;
const SRP_MODELS = data.srpModels as Record<string, string>;
const SRP_CURRENTS = data.srpCurrents as Record<string, string>;
const DROPS = data.dropProperties as Record<string, { drop: string[]; mint?: { id: string; name: string; value: string } }>;
const RENAMED_FUSES = data.renamedFuses as Record<string, { holder: string; formerLabel: string }>;
const WAGO = data.wagoHalves as Record<string, { half: string; aspect: number }>;
const FUSE_HOLDERS = data.fuseHolders as Record<string, { holderId: string; formerLabel: string; fuseLabel: string }>;

const CLB_INDEPENDENT = 'blue-sea-clb-block-independent';
const CLB = 'blue-sea-clb-block';
const CLB_LABEL = 'ST CLB Circuit Breaker Block (Independent)';
const CLB_MODELS: Record<number, { id: string; name: string; socketStyle: string }> = {
	6: { id: 'bluesea-5050', name: '5050 ST CLB · 6 position', socketStyle: 'independent-six' },
	12: { id: 'bluesea-5051', name: '5051 ST CLB · 12 position', socketStyle: 'independent' }
};
const MASS_COMBI = new Set(['mastervolt-mass-combi-pro', 'mastervolt-mass-combi-ultra', 'mastervolt-ac-master']);
const LITIME_OLD_VOLTAGES = new Set(['14.6 V', '14.6V']);
const COMMA_DECIMAL = /^(\s*~?-?\d+),(\d+)(\s*\D*)$/;
const BAT_LABEL = /^(?:battery|batt|bat) ?(\d+)(?: ([+-]))?$/i;

const baseOf = (id: string): string => id.replace(/-\d{10,}-\w+$/, '').replace(/-\d+-[a-z0-9]+$/, '');
const propertiesOf = (node: OldNode): OldProperty[] => (node.data?.['properties'] as OldProperty[] | undefined) ?? [];
const withData = (node: OldNode, patch: Record<string, unknown>): OldNode => ({ ...node, data: { ...node.data, ...patch } });
const withoutEdited = (properties: OldProperty[], id: string): OldProperty[] => properties.filter((property) => property.userEdited || baseOf(property.id) !== id);
const isType = (port: OldPort, type: string): boolean => !port.custom && port.type === type;

function fixValues(node: OldNode): OldNode {
	const properties = propertiesOf(node);
	const fixed = properties.map((property) => {
		const value = property.value;
		if (typeof value !== 'string') return property;
		const match = COMMA_DECIMAL.exec(value);
		return match ? { ...property, value: `${match[1]}.${match[2]}${match[3]}` } : property;
	});
	return fixed.some((property, index) => property !== properties[index]) ? withData(node, { properties: fixed }) : node;
}

function fixIdentity(node: OldNode): OldNode {
	const d = node.data ?? {};
	const componentId = d['componentId'] as string | undefined;
	let next = node;
	if ((componentId === 'plug-socket' || componentId === 'plug-socket-double') && /-us-(120|240-split)$/.test(String(d['model'] ?? '')) && d['socketStyle'] !== 'us') {
		next = withData(next, { socketStyle: 'us' });
	}
	if (componentId === 'victron-lynx-class-t-power-in' && d['model'] === 'lynx-power-in') {
		const { fuses: _fuses, ...rest } = next.data ?? {};
		next = {
			...next,
			data: {
				...rest,
				componentId: 'victron-lynx-power-in',
				model: 'lynx-power-in-m10',
				'max-rating': 1000,
				...(d['brandShape'] === componentId ? { brandShape: 'victron-lynx-power-in' } : {}),
				...(d['label'] === 'Lynx Class-T Power In' ? { label: 'Lynx Power In' } : {})
			}
		};
	}
	if (next.data?.['componentId'] === 'victron-lynx-class-t-power-in' && next.data['fuses'] === undefined) {
		const rating = Number.parseInt(String(next.data['max-rating'] ?? '400').replace(/[^\d]/g, ''), 10);
		const amps = rating > 0 && rating <= 400 ? rating : 400;
		next = withData(next, { 'max-rating': 400, fuses: [{ label: 'Battery 1', amp: `${amps}A` }, { label: 'Battery 2', amp: `${amps}A` }] });
	}
	const ports = (next.ports ?? []).map((port) => {
		const match = port.label ? BAT_LABEL.exec(port.label) : null;
		return match ? { ...port, label: `BAT ${match[1]}${match[2] ? ` ${match[2]}` : ''}` } : port;
	});
	if (ports.some((port, index) => port !== next.ports?.[index])) next = { ...next, ports };
	const selector = next.data?.['model'] ? SWITCHES[String(next.data['model'])] : undefined;
	if (selector) next = withData(next, { componentId: selector.componentId, model: selector.model, switchTopology: selector.switchTopology, brandShape: selector.componentId, width: selector.width, height: selector.height });
	if (componentId === 'redarc-bcdc-classic') {
		const moved = BCDC[String(next.data?.['model'] ?? '')];
		if (moved) next = withData(next, { componentId: moved.componentId, model: moved.model, ...(next.data?.['brandShape'] === componentId ? { brandShape: moved.componentId } : {}) });
		else {
			const current = next.ports ?? [];
			const hasPv = current.some((port) => isType(port, 'PV+') || isType(port, 'PV-'));
			const extra: OldPort[] = hasPv ? [] : [{ id: `${next.id}-pv-pos`, placement: { side: 'left' }, type: 'PV+' }, { id: `${next.id}-pv-neg`, placement: { side: 'left' }, type: 'PV-' }];
			next = { ...withData(next, { properties: withoutEdited(propertiesOf(next), 'max-pv-isc') }), ports: [...current, ...extra] };
		}
	}
	if (componentId === 'redarc-tvms') {
		const relabeled = (next.ports ?? []).map((port) => {
			if (port.placement?.side !== 'top' || !isType(port, 'DC+')) return port;
			const { role: _role, ...rest } = port;
			return { ...rest, type: 'SIG', ...(port.label === 'INV +' ? { label: 'INV' } : {}) };
		});
		next = { ...withData(next, { properties: withoutEdited(propertiesOf(next), 'shunt-rating') }), ports: relabeled };
	}
	if (componentId === 'litime-dcdc-charger') {
		next = withData(next, { properties: propertiesOf(next).map((property) => (!property.userEdited && baseOf(property.id) === 'dc-output-voltage' && LITIME_OLD_VOLTAGES.has(String(property.value).trim()) ? { ...property, value: '12 V' } : property)) });
	}
	if (componentId === 'redarc-srp-mppt') {
		const was = String(next.data?.['model'] ?? '');
		const model = SRP_MODELS[was] ?? was;
		const current = SRP_CURRENTS[model];
		const properties = withoutEdited(propertiesOf(next), 'max-pv-isc').map((property) => (!property.userEdited && current && baseOf(property.id) === 'charge-current' ? { ...property, value: current } : property));
		next = withData(next, { ...(model === was ? {} : { model }), properties });
	}
	if (componentId === 'renogy-ip67-dcdc-mppt') {
		const properties = propertiesOf(next);
		const collapse = !properties.some((property) => property.userEdited && baseOf(property.id).startsWith('dc-output-voltage')) && properties.some((property) => baseOf(property.id) === 'dc-output-voltage-min');
		const collapsed = collapse
			? properties.flatMap((property) => {
					const base = baseOf(property.id);
					if (base === 'dc-output-voltage-max') return [];
					return base === 'dc-output-voltage-min' ? [{ ...property, id: property.id.replace('dc-output-voltage-min', 'dc-output-voltage'), name: 'DC Output Voltage' }] : [property];
				})
			: properties;
		next = withData(next, { ...(String(next.data?.['model'] ?? '') === 'rbc2125ds' ? { model: 'rbc2125ds-12v' } : {}), ...(collapse ? { properties: collapsed } : {}) });
	}
	if (componentId && MASS_COMBI.has(componentId)) {
		const properties = propertiesOf(next);
		const has = (id: string) => properties.some((property) => baseOf(property.id) === id);
		const collapse = !properties.some((property) => property.userEdited && baseOf(property.id).startsWith('ac-output-voltage')) && has('ac-output-voltage-min');
		let output = properties;
		if (collapse) {
			let done = false;
			output = properties.flatMap((property) => {
				const base = baseOf(property.id);
				if (base === 'ac-output-voltage-max') return [];
				if (base !== 'ac-output-voltage-min') return [property];
				if (done) return [];
				done = true;
				const mint = (id: string, name: string, value: string) => ({ ...property, id, name, value });
				const hasInput = componentId !== 'mastervolt-ac-master';
				return [
					...(has('ac-output-voltage') ? [] : [mint('ac-output-voltage', 'AC Output Voltage', '230 V')]),
					...(hasInput && !has('ac-input-voltage-min') ? [mint('ac-input-voltage-min', 'AC Input Voltage Min', '184 V')] : []),
					...(hasInput && !has('ac-input-voltage-max') ? [mint('ac-input-voltage-max', 'AC Input Voltage Max', '275 V')] : [])
				];
			});
		}
		if (componentId === 'mastervolt-mass-combi-ultra') {
			output = output.map((property) => (!property.userEdited && baseOf(property.id) === 'charge-current' ? { ...property, id: property.id.replace('charge-current', 'ac-charger-charge-current'), name: 'AC Charger Charge Current' } : property));
		}
		if (output !== properties) next = withData(next, { properties: output });
	}
	const drops = componentId ? DROPS[componentId] : undefined;
	if (drops) {
		const properties = propertiesOf(next);
		let minted = !drops.mint || properties.some((property) => baseOf(property.id) === drops.mint?.id);
		const trimmed = properties.flatMap((property) => {
			if (property.userEdited || !drops.drop.includes(baseOf(property.id))) return [property];
			if (minted || !drops.mint) return [];
			minted = true;
			return [{ ...property, id: property.id.replace(baseOf(property.id), drops.mint.id), name: drops.mint.name, value: drops.mint.value }];
		});
		if (trimmed.length !== properties.length || trimmed.some((property, index) => property !== properties[index])) next = withData(next, { properties: trimmed });
	}
	return next;
}

/** Parts that became a different component, or a model of one. */
function fixComponent(node: OldNode): OldNode {
	const d = node.data ?? {};
	const componentId = d['componentId'] as string | undefined;
	if (componentId === CLB_INDEPENDENT) {
		const blades = Number(d['bladeCount'] ?? 12);
		const model = CLB_MODELS[blades] ?? (CLB_MODELS[12] as { id: string; name: string; socketStyle: string });
		return withData(node, {
			componentId: CLB,
			brandShape: CLB,
			model: d['model'] ?? model.id,
			modelName: d['modelName'] ?? model.name,
			subtitle: d['subtitle'] ?? model.name,
			socketStyle: model.socketStyle,
			hasNegativeBus: false,
			...(d['label'] === CLB_LABEL ? { label: 'ST CLB Circuit Breaker Block' } : {})
		});
	}
	const renamed = componentId ? RENAMED_FUSES[componentId] : undefined;
	if (renamed) {
		const { brandColor: _c, brandShape: _s, isBranded: _b, showBrand: _sb, model: _m, modelName: _mn, subtitle: _st, shapeAspect: _a, ...rest } = d;
		return { ...node, data: { ...rest, componentId: renamed.holder, brand: 'generic', properties: propertiesOf(node).filter((property) => baseOf(property.id) !== 'max-voltage') } };
	}
	const holder = componentId ? FUSE_HOLDERS[componentId] : undefined;
	if (holder && d['label'] === holder.formerLabel) return withData(node, { label: holder.fuseLabel });
	const wago = componentId ? WAGO[componentId] : undefined;
	if (wago) {
		const keepsAspect = d['freeAspect'] || typeof d['shapeAspect'] === 'number';
		return withData(node, { componentId: 'wago-832', model: wagoModel(d['model']), ...(d['brandShape'] === componentId ? { brandShape: 'wago-832' } : {}), plugHalf: wago.half, ...(keepsAspect ? {} : { shapeAspect: wago.aspect }) });
	}
	if (componentId === 'wago-832' && wagoModel(d['model']) !== d['model']) return withData(node, { model: wagoModel(d['model']) });
	return node;
}

const wagoModel = (model: unknown): unknown => (typeof model === 'string' ? model.replace(/^wago-832-(?:female|male)-(\d)p$/, 'wago-832-$1p') : model);

/** A third line on a three-phase part was once called L. */
function fixThreePhase(node: OldNode): OldNode {
	const ports = node.ports ?? [];
	if (!ports.some((port) => isType(port, 'L2'))) return node;
	const namesL1 = ports.some((port) => isType(port, 'L') && port.label === 'L1');
	const isThird = (port: OldPort) => isType(port, 'L') && (/^L3$|\(L3\)$/.test(port.marking ?? '') || (namesL1 && port.label === 'L3'));
	const standard = (port: OldPort, type: string, label: string) => {
		const { label: _label, ...rest } = port;
		return { ...rest, type, ...(port.label === label ? {} : port.label ? { label: port.label } : {}) };
	};
	return { ...node, ports: ports.map((port) => (isThird(port) ? standard(port, 'L3', 'L3') : namesL1 && isType(port, 'L') && port.label === 'L1' ? standard(port, 'L1', 'L1') : port)) };
}

/** A name that only repeats the port's type says nothing, so it goes. */
/** The name a port goes by when nothing's written on it (`palette` Q). */
function defaultPortName(port: OldPort): string {
	const type = PORT_NAMES.types[String(port.type)] ? String(port.type) : 'OPEN';
	const role = port.role ? PORT_NAMES.roles[port.role] : undefined;
	const numbered = PORT_NAMES.types[type]?.numberedCaption;
	const ordinal = port['ordinal'] as number | undefined;
	if (role === undefined && numbered && ordinal != null) return `${numbered[0]} ${ordinal} ${numbered[1]}`;
	return [role, role !== undefined && ordinal != null ? String(ordinal) : '', PORT_NAMES.types[type]?.caption ?? ''].filter(Boolean).join(' ');
}

/** A name or marking that only says what the port would be called anyway goes. */
function fixRepeatedNames(node: OldNode): OldNode {
	const ports = node.ports ?? [];
	let changed = false;
	const next = ports.map((port) => {
		if (port.custom) return port;
		const name = defaultPortName(port);
		const isMarkingRepeated = port.marking != null && port.marking === name;
		const marking = isMarkingRepeated ? undefined : port.marking;
		const isLabelRepeated = port.label != null && (port.label === marking || port.label === name);
		if (!isMarkingRepeated && !isLabelRepeated) return port;
		changed = true;
		const { marking: _marking, label: _label, ...rest } = port;
		return { ...rest, ...(isMarkingRepeated || port.marking === undefined ? {} : { marking: port.marking }), ...(isLabelRepeated || port.label === undefined ? {} : { label: port.label }) };
	});
	return changed ? { ...node, ports: next } : node;
}

export function migrateOldNodes(nodes: OldNode[]): OldNode[] {
	return nodes.map((node) => fixRepeatedNames(fixThreePhase(fixLynxTerminals(fixIdentity(fixComponent(fixFuseBodySize(fixValues(node))))))));
}

const DISTRIBUTORS = distributorData.table as unknown as Record<string, { positions: number[]; defaultPorts: (OldPort & { placement: { side: string; offset?: number } })[] }>;

const isFeed = (port: OldPort): boolean => port.type === 'DC+' && (port.role === 'in' || port.role === 'out');
const isBareTerminal = (port: OldPort): boolean => !port.custom && port.type === 'DC+' && port.role == null && port['ordinal'] == null;

/**
 * A distributor from before each way had its own terminal gets the ones it's missing:
 * a bare terminal becomes the nearest way, the rest are added, and a fuse on a wire takes that way's number.
 */
export function fillDistributorPorts(node: OldNode, wires: (OldWire & { sourcePortId?: string; targetPortId?: string })[]): OldNode {
	const entry = DISTRIBUTORS[String(node.data?.['componentId'] ?? '')];
	if (!entry || node.data?.['portRolesPending'] === true || !Array.isArray(node.ports)) return node;
	const { positions, defaultPorts } = entry;
	const independent = new Set(positions);
	const offsetOf = (port: OldPort): number => port.placement?.offset ?? 0.5;
	let ports: OldPort[] = node.ports;
	const sharedIn = defaultPorts.find((port) => isFeed(port) && port.role === 'in' && !independent.has(port['ordinal'] as number));
	const numberless = ports.filter((port) => isFeed(port) && port.role === 'in' && port['ordinal'] == null);
	if (sharedIn?.['ordinal'] != null && numberless.length === 1) ports = ports.map((port) => (port === numberless[0] ? { ...port, ordinal: sharedIn['ordinal'] } : port));
	const nearestDefault = (port: OldPort) =>
		defaultPorts.filter((candidate) => candidate.placement.side === port.placement?.side).reduce<(typeof defaultPorts)[number] | undefined>((best, candidate) => (!best || Math.abs(offsetOf(candidate) - offsetOf(port)) < Math.abs(offsetOf(best) - offsetOf(port)) ? candidate : best), undefined);
	if (ports.some((port) => isFeed(port) && port.role === 'out' && port.marking === String(port['ordinal']))) {
		ports = ports.map((port) => {
			if (!isFeed(port) || port.role !== 'out' || port.marking !== String(port['ordinal'])) return port;
			const { marking: _marking, ...rest } = port;
			return rest;
		});
	}
	let added = 0;
	const claimed: OldPort[] = [];
	for (const ordinal of positions) {
		const missing = defaultPorts.filter((wanted) => isFeed(wanted) && wanted['ordinal'] === ordinal && !ports.some((port) => isFeed(port) && port.role === wanted.role && port['ordinal'] === wanted['ordinal']));
		for (const wanted of missing) {
			const fields = { role: wanted.role, ordinal, ...(wanted.marking ? { marking: wanted.marking } : {}), placement: { ...wanted.placement } };
			const bare = ports.find((port) => isBareTerminal(port) && nearestDefault(port) === wanted);
			if (bare) {
				const next = { ...bare, ...fields };
				ports = ports.map((port) => (port === bare ? next : port));
				claimed.push(next);
				continue;
			}
			const index = ports.filter((port) => port.placement?.side === wanted.placement.side).length;
			ports = [...ports, { id: `${node.id}-${wanted.role}-${ordinal}`, type: wanted.type, ...fields, index }];
		}
		if (missing.length > 0) added += 1;
	}
	if (ports === node.ports) return node;
	let nodeData = node.data as Record<string, unknown>;
	if (added > 0 && typeof nodeData['bladeCount'] === 'number') nodeData = { ...nodeData, bladeCount: nodeData['bladeCount'] + added };
	type Fuse = { connectedNodeId?: string; position?: number | null; calculationInfo?: { userOverride?: boolean } };
	for (const port of claimed) {
		const wire = wires.find((candidate) => (candidate.sourceNodeId === node.id && candidate.sourcePortId === port.id) || (candidate.targetNodeId === node.id && candidate.targetPortId === port.id));
		const far = wire && (wire.sourceNodeId === node.id ? wire.targetNodeId : wire.sourceNodeId);
		const fuses = (nodeData['fuses'] ?? []) as Fuse[];
		if (!far) continue;
		if (port.role === 'in') {
			const kept = fuses.filter((fuse) => fuse.connectedNodeId !== far || fuse.position != null || fuse.calculationInfo?.userOverride);
			if (kept.length !== fuses.length) nodeData = { ...nodeData, fuses: kept };
			continue;
		}
		const at = fuses.findIndex((fuse) => fuse.connectedNodeId === far && fuse.position == null);
		if (at >= 0 && !fuses.some((fuse) => fuse.position === port['ordinal'])) nodeData = { ...nodeData, fuses: fuses.map((fuse, index) => (index === at ? { ...fuse, position: port['ordinal'] as number } : fuse)) };
	}
	return { ...node, ports, data: nodeData };
}

/** Everything loading does to a file's parts, and the wires those parts carry along. */
export function migrateOldFile<W extends OldWire>(nodes: OldNode[], wires: W[]): GeometryFixes<OldNode, W> {
	const split = splitOldPlugs(migrateOldNodes(nodes), wires);
	return fixOldGeometry(split.nodes.map((node) => fillDistributorPorts(node, split.wires)), split.wires);
}
