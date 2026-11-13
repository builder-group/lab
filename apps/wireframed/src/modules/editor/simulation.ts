import type { DiagramNode } from '@/modules/diagram';
import type { EnergyControl, EnergyFlow, EnergyNode, NodeState } from '@/modules/engine';

/** What's been chosen for one part: its switch position, a set current, and its board devices' positions. */
export interface PartChoice {
	state?: string;
	amps?: number;
	devices?: Record<string, string>;
}

export type SimulationChoices = Record<string, PartChoice>;

const STORAGE_KEY = 'wireframe-simulation-v2';
const MAX_DIAGRAMS = 40;
const MAX_AMPS = 1e4;
const FULL_OUTPUT = 0.999;

/** How choices go to the engine: one entry per part, then one per device, in a stable order. */
export function encodeChoices(choices: SimulationChoices): NodeState[] {
	return Object.keys(choices)
		.sort()
		.flatMap((nodeId) => {
			const { state, amps, devices = {} } = choices[nodeId] as PartChoice;
			const entries: NodeState[] = [];
			if (state !== undefined || amps !== undefined) {
				entries.push({ nodeId, ...(state !== undefined ? { state } : {}), ...(amps !== undefined ? { amps } : {}) });
			}
			for (const deviceId of Object.keys(devices).sort()) entries.push({ nodeId, deviceId, state: devices[deviceId] as string });
			return entries;
		});
}

export function setPosition(choices: SimulationChoices, nodeId: string, state: string): SimulationChoices {
	return { ...choices, [nodeId]: { ...choices[nodeId], state } };
}

export function setPositions(choices: SimulationChoices, nodeIds: string[], state: string): SimulationChoices {
	return nodeIds.reduce((current, nodeId) => setPosition(current, nodeId, state), choices);
}

export function setDevicePosition(choices: SimulationChoices, nodeId: string, deviceId: string, state: string): SimulationChoices {
	const part = choices[nodeId];
	return { ...choices, [nodeId]: { ...part, devices: { ...part?.devices, [deviceId]: state } } };
}

/** Null goes back to what the part is rated for. A part left with no choices drops off the list. */
export function setAmps(choices: SimulationChoices, nodeId: string, amps: number | null): SimulationChoices {
	const { amps: _amps, ...rest } = choices[nodeId] ?? {};
	const part: PartChoice = amps === null ? rest : { ...rest, amps };
	const { [nodeId]: _old, ...others } = choices;
	return part.state === undefined && part.amps === undefined && part.devices === undefined ? others : { ...others, [nodeId]: part };
}

export const isNewPosition = (current: string | null | undefined, next: string): boolean => next !== '' && next !== (current ?? '');

/** Where a click takes a switch. */
export function nextPosition(control: EnergyControl, current: string | null | undefined): string {
	if (control.kind === 'toggle') return current === 'off' ? 'on' : 'off';
	const ids = control.positions.map((position) => position.id);
	if (ids.length === 0) return current ?? '';
	const index = current === null || current === undefined ? -1 : ids.indexOf(current);
	return ids[(index + 1) % ids.length] as string;
}

/** Choices for parts or devices that are no longer on the diagram are dropped. Unchanged choices keep their identity. */
export function pruneChoices(choices: SimulationChoices, nodes: DiagramNode[]): SimulationChoices {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	let changed = false;
	const kept: SimulationChoices = {};
	for (const [nodeId, part] of Object.entries(choices)) {
		const node = byId.get(nodeId);
		if (!node) {
			changed = true;
			continue;
		}
		if (!part.devices) {
			kept[nodeId] = part;
			continue;
		}
		const devices = (node.data['consumerUnitDevices'] as { id: string }[] | undefined) ?? [];
		const ordinals = node.ports.filter((port) => (port.role === 'out' || port.role === 'common') && port.ordinal !== undefined).map((port) => `way-${port.ordinal}`);
		const known = new Set([...devices.map((device) => device.id), ...ordinals]);
		const entries = Object.entries(part.devices).filter(([deviceId]) => known.has(deviceId));
		if (entries.length === Object.keys(part.devices).length) {
			kept[nodeId] = part;
			continue;
		}
		changed = true;
		const { devices: _devices, ...rest } = part;
		if (entries.length > 0) kept[nodeId] = { ...rest, devices: Object.fromEntries(entries) };
		else if (rest.state !== undefined || rest.amps !== undefined) kept[nodeId] = rest;
	}
	return changed ? kept : choices;
}

// Readings -----------------------------------------------------------------

export const positiveOrNull = (value: number | null | undefined): number | null =>
	typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

const decimalsFor = (value: number): number => (value < 1 ? 2 : value < 100 ? 1 : 0);
const roundTo = (value: number, decimals: number): number => Math.round(value * 10 ** decimals) / 10 ** decimals;
const shownDecimals = (value: number): number => decimalsFor(roundTo(value, decimalsFor(value)));
const roundAmps = (value: number): number => roundTo(value, shownDecimals(value));
const ampsText = (value: number): string => (value === 0 ? '0' : roundAmps(value).toFixed(shownDecimals(value)));

export const batteryReading = (amps: number): string => `${ampsText(amps)} A`;

export function powerReading(amps: number, wattsPerAmp: number | null, separator = ' '): string {
	if (!wattsPerAmp) return `${ampsText(amps)}${separator}A`;
	const watts = amps * wattsPerAmp;
	return `${watts >= 100 ? Math.round(watts / 10) * 10 : Math.round(watts)}${separator}W`;
}

export const exactReading = (amps: number, wattsPerAmp: number | null): string => (wattsPerAmp ? `${Math.round(amps * wattsPerAmp)} W` : batteryReading(amps));

export const limitReading = (amps: number, wattsPerAmp: number | null): string => (wattsPerAmp ? `${Math.round(amps * wattsPerAmp)}W` : `${roundAmps(amps)}A`);

export const overrideText = (amps: number, wattsPerAmp: number | null): string => String(wattsPerAmp ? Math.round(amps * wattsPerAmp) : roundAmps(amps));

export function placeholderText(amps: number | null | undefined, wattsPerAmp: number | null): string {
	if (amps === null || amps === undefined) return '—';
	return wattsPerAmp ? powerReading(amps, wattsPerAmp, '').slice(0, -1) : overrideText(amps, null);
}

export type AmpsEntry = { kind: 'clear' } | { kind: 'keep' } | { kind: 'set'; amps: number };

/** Typed figures are in watts on an AC load, amps otherwise. A comma counts as a decimal point. */
export function parseAmpsEntry(text: string, wattsPerAmp: number | null): AmpsEntry {
	const cleaned = text.trim().replace(',', '.');
	if (cleaned === '') return { kind: 'clear' };
	const value = Number(cleaned);
	if (!Number.isFinite(value) || value < 0) return { kind: 'keep' };
	const amps = wattsPerAmp ? Math.round((value / wattsPerAmp) * 1e3) / 1e3 : roundAmps(value);
	return { kind: 'set', amps: Math.min(amps, MAX_AMPS) };
}

export interface Shortfall {
	asked: number;
	got: number;
	unit: 'W' | 'A';
}

type ShortfallNode = Pick<EnergyNode, 'state' | 'amps' | 'suppliedFraction' | 'wattsPerAmp'>;

/** When AC loads ask for more than the supply gives. Counts in watts unless a load has no power figure. */
export function acShortfall(loads: ShortfallNode[]): Shortfall | null {
	const running = loads.filter((load) => load.state !== 'off' && load.amps !== null && load.amps !== undefined && load.amps > 0);
	const inWatts = running.every((load) => positiveOrNull(load.wattsPerAmp) !== null);
	let asked = 0;
	let got = 0;
	for (const load of running) {
		const scale = inWatts ? (positiveOrNull(load.wattsPerAmp) as number) : 1;
		asked += (load.amps as number) * scale;
		got += (load.amps as number) * (load.suppliedFraction ?? 1) * scale;
	}
	return asked - got > (inWatts ? 0.5 : 0.05) ? { asked, got, unit: inWatts ? 'W' : 'A' } : null;
}

export const shortfallReading = (value: number, unit: 'W' | 'A'): string => exactReading(value, unit === 'W' ? 1 : null);

// Arrays ---------------------------------------------------------------------

/** Panels the engine treats as one array, which the panel shows as one row. */
export function arrayGroups(flow: EnergyFlow | null): string[][] {
	const groups = new Map<string, string[]>();
	for (const node of flow?.nodes ?? []) {
		if (!node.arrayId) continue;
		groups.set(node.arrayId, [...(groups.get(node.arrayId) ?? []), node.id]);
	}
	return [...groups.values()];
}

type RatedNode = Pick<EnergyNode, 'id' | 'ratedAmps'>;

/** How much sun an array is getting, read back from the current set on its first rated panel. */
export function arrayFraction(choices: SimulationChoices, panels: RatedNode[]): number {
	const rated = panels.find((panel) => panel.ratedAmps !== null && panel.ratedAmps !== undefined && panel.ratedAmps > 0);
	if (!rated) return 1;
	const amps = choices[rated.id]?.amps;
	return amps === undefined ? 1 : Math.min(1, Math.max(0, amps / (rated.ratedAmps as number)));
}

/** Sets every panel's current to that share of its rating. Nearly full goes back to rated. */
export function setArrayOutput(choices: SimulationChoices, panels: RatedNode[], fraction: number): SimulationChoices {
	const share = Math.min(1, Math.max(0, fraction));
	let next = choices;
	for (const panel of panels) {
		if (panel.ratedAmps === null || panel.ratedAmps === undefined || panel.ratedAmps <= 0) continue;
		next = setAmps(next, panel.id, share >= FULL_OUTPUT ? null : Math.round(panel.ratedAmps * share * 1e3) / 1e3);
	}
	return next;
}

/** Current doesn't really flow between panels of one array, so those wires are shown as dormant. */
export function withoutFlowInside(flow: EnergyFlow | null, groups: Set<string>): EnergyFlow | null {
	if (!flow || groups.size < 2) return flow;
	let changed = false;
	const edges = flow.edges.map((edge) => {
		if (!groups.has(edge.fromNodeId) || !groups.has(edge.toNodeId) || edge.flow === 'none') return edge;
		changed = true;
		return { ...edge, flow: 'none', amps: 0 };
	});
	return changed ? { ...flow, edges } : flow;
}

export interface SimulationSummary {
	energised: number;
	components: number;
}

export function summarise(flow: EnergyFlow | null): SimulationSummary {
	let energised = 0;
	let components = 0;
	for (const node of flow?.nodes ?? []) {
		if (node.collapsed || node.decoration) continue;
		if (node.power !== 'neutral') components += 1;
		if (node.power === 'live') energised += 1;
	}
	return { energised, components };
}

// What a switch connects -----------------------------------------------------

type FlowEdge = EnergyFlow['edges'][number] & { fromPortId?: string; toPortId?: string };

/** The parts just outside an array, which name it in the panel. */
export function neighboursOf(flow: EnergyFlow | null, nodeIds: string[]): string[] {
	const inside = new Set(nodeIds);
	const others = (flow?.edges ?? []).flatMap((edge) =>
		inside.has(edge.fromNodeId) === inside.has(edge.toNodeId) ? [] : [inside.has(edge.fromNodeId) ? edge.toNodeId : edge.fromNodeId]
	);
	return [...new Set(others)];
}

export function neighboursOfPort(flow: EnergyFlow | null, nodeId: string, portId: string): string[] {
	const others = ((flow?.edges ?? []) as FlowEdge[]).flatMap((edge) =>
		edge.fromNodeId === nodeId && edge.fromPortId === portId ? [edge.toNodeId] : edge.toNodeId === nodeId && edge.toPortId === portId ? [edge.fromNodeId] : []
	);
	return [...new Set(others)];
}

/** Which of a switch's connections feed it and which it feeds, for the line under its name. */
export function feedingAndFed(flow: EnergyFlow | null, nodeId: string, ports: { id: string; role?: string }[]): { feeding: string[]; fed: string[] } {
	const order = ports.map((port) => port.id);
	const roles = new Map(ports.map((port) => [port.id, port.role]));
	const edges = ((flow?.edges ?? []) as FlowEdge[]).filter((edge) => (edge.fromNodeId === nodeId) !== (edge.toNodeId === nodeId));
	const portOf = (edge: FlowEdge): string => (edge.fromNodeId === nodeId ? edge.fromPortId : edge.toPortId) as string;
	const rank = (edge: FlowEdge): number => {
		const index = order.indexOf(portOf(edge));
		return index < 0 ? order.length : index;
	};
	const hasRoles = edges.some((edge) => roles.get(portOf(edge)) !== undefined);
	const isFlowing = !hasRoles && edges.some((edge) => edge.flow === 'forward');
	const firstPort = hasRoles || isFlowing ? null : [...edges].sort((a, b) => rank(a) - rank(b)).map(portOf)[0];
	const feeding: string[] = [];
	const fed: string[] = [];
	const seen = new Set<string>();
	for (const edge of [...edges].sort((a, b) => rank(a) - rank(b))) {
		const other = edge.fromNodeId === nodeId ? edge.toNodeId : edge.fromNodeId;
		if (seen.has(other)) continue;
		seen.add(other);
		const role = roles.get(portOf(edge));
		const isFeed = hasRoles ? role === 'position' || role === 'in' : isFlowing ? edge.flow === 'forward' && edge.toNodeId === nodeId : portOf(edge) === firstPort;
		(isFeed ? feeding : fed).push(other);
	}
	return { feeding, fed };
}

// Remembering choices ---------------------------------------------------------

interface StoredChoices {
	v: 2;
	diagrams: Record<string, { states: SimulationChoices; at: number }>;
}

function readStore(): StoredChoices {
	try {
		const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as StoredChoices | null;
		return parsed?.v === 2 && parsed.diagrams ? parsed : { v: 2, diagrams: {} };
	} catch {
		return { v: 2, diagrams: {} };
	}
}

export const loadChoices = (diagramId: string): SimulationChoices => readStore().diagrams[diagramId]?.states ?? {};

export function saveChoices(diagramId: string, choices: SimulationChoices): void {
	const store = readStore();
	if (Object.keys(choices).length === 0) delete store.diagrams[diagramId];
	else store.diagrams[diagramId] = { states: choices, at: Date.now() };
	const ids = Object.keys(store.diagrams);
	if (ids.length > MAX_DIAGRAMS) {
		ids.sort((a, b) => (store.diagrams[b]?.at ?? 0) - (store.diagrams[a]?.at ?? 0))
			.slice(MAX_DIAGRAMS)
			.forEach((id) => delete store.diagrams[id]);
	}
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
	} catch {
		// Remembering choices is a convenience. Without storage they last for the session.
	}
}
