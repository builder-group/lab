import type { CatalogModel, CatalogPort, ComponentLibrary, ModelProperty } from '@/modules/catalog';
import { isMultiStepTopology, multiStepPlan, switchTopology, type SwitchTopology } from '@/modules/engine';
import { withModel } from './operations';
import type { DiagramNode } from './types';

/**
 * A switch's "Type" property picks how it's wired, which the engine calls its topology: how many
 * positions it has and what each joins. Changing it moves the switch to a model with that
 * topology, or adds and removes ports when no model has it.
 */

const SELECTOR_TOPOLOGIES: Record<string, string> = {
	'Selector 4 Position': 'selector-4-position',
	'Selector 3 Position': 'selector-3-position',
	'Dual Circuit': 'dual-circuit',
	'Dual Circuit Plus': 'dual-circuit-plus'
};
const STEP_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9];
const SOURCE_OPTIONS = ['2 Sources + OFF', '3 Sources + OFF'];
const STEP_OPTIONS = STEP_COUNTS.map((count) => `${count} Positions + OFF`);

const positionsIn = (value: string): number | null => {
	const count = Number(/^(\d)\s+Positions?\s*\+\s*OFF$/i.exec(value.trim())?.[1] ?? Number.NaN);
	return STEP_COUNTS.includes(count) ? count : null;
};

const sourcesIn = (value: string): number | null => {
	if (SELECTOR_TOPOLOGIES[value]) return null;
	const count = Number(/^(\d)\s+Sources?\b/i.exec(value.trim())?.[1] ?? Number.NaN);
	return count === 2 || count === 3 ? count : null;
};

/** The types a switch offers. Empty for anything that isn't a switch with a choice. */
export function switchTypeOptions(node: DiagramNode): string[] {
	const topology = switchTopology(node);
	if (isMultiStepTopology(topology?.id)) return STEP_OPTIONS;
	if (topology?.id.startsWith('ac-source-') || node.ports.some((port) => port.type === 'L' || port.type === 'L1')) return topology ? SOURCE_OPTIONS : [];
	if (!topology) return [];
	const live = node.ports.filter((port) => port.type === 'DC+').length;
	if (live >= 4) return ['Dual Circuit', 'Dual Circuit Plus'];
	return live === 3 ? ['Selector 4 Position', 'Selector 3 Position'] : [];
}

export const isSwitchTypeProperty = (property: ModelProperty): boolean => property.name.trim().toLowerCase() === 'type';

function topologyFor(value: string, poles: string | null, current: SwitchTopology): string | null {
	const named = SELECTOR_TOPOLOGIES[value];
	if (named) return named;
	const positions = positionsIn(value);
	if (positions) {
		const plan = multiStepPlan(current.id);
		return plan ? `multi-step-${plan}-${positions}` : null;
	}
	const sources = sourcesIn(value);
	if (!sources) return null;
	const pole = (poles ?? '').toLowerCase();
	if (pole.startsWith('quad') || pole.startsWith('4')) return sources === 2 ? 'ac-source-2-dual-out' : 'ac-source-3-split';
	if (pole.startsWith('tri') || pole.startsWith('3')) return sources === 3 ? 'ac-source-3-split' : 'ac-source-2-split';
	return sources === 3 ? 'ac-source-3' : 'ac-source-2';
}

/** The model that has this topology, matching what's set on the switch as closely as it can. */
function modelWithTopology(library: ComponentLibrary | null, topology: string, properties: ModelProperty[], currentTopology: string, legend: unknown): CatalogModel | null {
	const models = (library?.models ?? []).filter((model) => {
		const own = model.dataOverrides?.['switchTopology'];
		return (typeof own === 'string' ? own : currentTopology === topology ? topology : null) === topology;
	});
	const [first] = models;
	if (!first) return null;
	const wanted = new Map(properties.filter((property) => !isSwitchTypeProperty(property)).map((property) => [property.id, String(property.value ?? '').trim()]));
	let best = first;
	let bestScore = -1;
	for (const model of models) {
		const ownLegend = model.dataOverrides?.['camLegend'];
		const matching = model.properties.filter((property) => !isSwitchTypeProperty(property) && wanted.get(property.id) === String(property.value ?? '').trim()).length;
		// A model named for particular sources only suits a switch already labelled that way.
		const score = matching + (legend && ownLegend === legend ? 100 : 0) - (!legend && ownLegend ? 1 : 0);
		if (score > bestScore) {
			bestScore = score;
			best = model;
		}
	}
	return best;
}

const SPARE_SIDES: CatalogPort['side'][] = ['left', 'top', 'bottom'];

function copiedOrdinals(from: CatalogPort[], fromCount: number, toCount: number, sideFor: (index: number) => CatalogPort['side'] | undefined): CatalogPort[] {
	const added: CatalogPort[] = [];
	for (let ordinal = fromCount + 1; ordinal <= toCount; ordinal++) {
		const side = sideFor(ordinal - fromCount - 1);
		for (const port of from) {
			added.push({
				...port,
				id: crypto.randomUUID(),
				ordinal,
				...(side ? { side } : {}),
				...(port.marking ? { marking: port.marking.replace(/\d+/, String(ordinal)) } : {})
			});
		}
	}
	return added;
}

function respreadSides(ports: CatalogPort[]): CatalogPort[] {
	const counts = new Map<string, number>();
	const seen = new Map<string, number>();
	for (const port of ports) counts.set(port.side, (counts.get(port.side) ?? 0) + 1);
	return ports.map((port) => {
		const index = seen.get(port.side) ?? 0;
		seen.set(port.side, index + 1);
		return { ...port, offset: (index + 1) / ((counts.get(port.side) ?? 1) + 1) };
	});
}

function portsForPositions(ports: CatalogPort[], count: number): CatalogPort[] | null {
	const commons = ports.filter((port) => port.role === 'common').length;
	const positions = ports.filter((port) => port.role === 'position');
	if (commons === 0 || positions.length === 0 || positions.length % commons !== 0) return null;
	const have = new Set(positions.map((port) => port.ordinal ?? 1)).size;
	if (have === count) return null;
	if (count < have) return ports.filter((port) => port.role !== 'position' || (port.ordinal ?? 1) <= count);
	const first = Math.min(...positions.map((port) => port.ordinal ?? 1));
	return respreadSides([...ports, ...copiedOrdinals(positions.filter((port) => (port.ordinal ?? 1) === first), have, count, () => undefined)]);
}

function portsForSources(ports: CatalogPort[], count: number): CatalogPort[] | null {
	const inputs = ports.filter((port) => port.role === 'in');
	const have = new Set(inputs.map((port) => port.ordinal ?? 1)).size;
	if (have === count || have === 0) return null;
	if (count < have) return ports.filter((port) => port.role !== 'in' || (port.ordinal ?? 1) <= count);
	const first = Math.min(...inputs.map((port) => port.ordinal ?? 1));
	const taken = new Set(inputs.map((port) => port.side));
	const free = SPARE_SIDES.filter((side) => !taken.has(side));
	return respreadSides([
		...ports,
		...copiedOrdinals(
			inputs.filter((port) => (port.ordinal ?? 1) === first),
			have,
			count,
			(index) => free[index] ?? SPARE_SIDES[SPARE_SIDES.length - 1]
		)
	]);
}

/** A switch with its Type set, as far as that changes the part. Returns null when the value names no topology. */
export function withSwitchType(node: DiagramNode, value: string, library: ComponentLibrary | null): DiagramNode | null {
	const current = switchTopology(node);
	if (!current) return null;
	const properties = node.modelProperties ?? [];
	const poles = properties.find((property) => property.name.trim().toLowerCase() === 'poles')?.value ?? null;
	const topology = topologyFor(value, poles, current);
	if (!topology) return null;
	const typed = properties.map((property) => (isSwitchTypeProperty(property) ? { ...property, value } : property));
	const model = modelWithTopology(library, topology, typed, current.id, node.data['camLegend']);
	if (model) {
		const fitted = withModel(node, model);
		return { ...fitted, id: node.id, x: node.x, y: node.y, data: { ...fitted.data, switchTopology: topology } };
	}
	const positions = positionsIn(value);
	const sources = sourcesIn(value);
	const ports = (sources ? portsForSources(node.ports, sources) : null) ?? (positions ? portsForPositions(node.ports, positions) : null) ?? node.ports;
	return { ...node, ports, modelProperties: typed, data: { ...node.data, switchTopology: topology } };
}
