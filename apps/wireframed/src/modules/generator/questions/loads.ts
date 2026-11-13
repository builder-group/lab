import type { ComponentLibrary, ModelProperty, PaletteEntry } from '@/modules/catalog';
import { loadCircuit, readConceptNumber } from '@/modules/engine';
import type { LoadRequest } from '../plan';
import { CUSTOM_APPLIANCE, type Circuit } from './design';

const CUSTOM_ARCHETYPE: Record<Circuit, string> = { dc: 'dc-electronics', ac: 'ac-electronics' };
const VOLTAGES: Record<Circuit, number[]> = { dc: [12, 24, 48], ac: [230, 120] };
const roundAmps = (value: number): number => Math.round(value * 100) / 100;

export interface LoadVariant {
	voltage?: number;
	modelId?: string;
	currentA: number;
	watts?: number;
}

export interface EngineLoad {
	componentId: string;
	modelId?: string;
	label?: string;
	archetype?: string;
	variants: LoadVariant[];
}

const number = (value: unknown): number | null => {
	const parsed = Number.parseFloat(String(value ?? ''));
	return Number.isFinite(parsed) ? parsed : null;
};

const reading = (properties: ModelProperty[], id: string): number | null => number(properties.find((property) => property.id === id)?.value);

const fromWatts = (watts: number, circuit: Circuit): LoadVariant[] => VOLTAGES[circuit].map((voltage) => ({ voltage, currentA: roundAmps(watts / voltage), watts }));

function variantsOf(entry: PaletteEntry, library: ComponentLibrary | undefined, circuit: Circuit): LoadVariant[] {
	const voltageOf = (properties: ModelProperty[]): number | null => (circuit === 'ac' ? reading(properties, 'ac-input-voltage') : readConceptNumber(properties, 'DEVICE_VOLTAGE'));
	const models = (library?.models ?? []).flatMap((model) => {
		const properties = model.resolved?.properties ?? model.properties;
		const voltage = voltageOf(properties);
		const currentA = reading(properties, 'rated-current');
		if (voltage === null || currentA === null) return [];
		const watts = reading(properties, 'rated-power');
		return [{ voltage, modelId: model.id, currentA, ...(watts !== null ? { watts } : {}) }];
	});
	if (models.length > 0) return models;
	const properties = entry.properties ?? [];
	const currentA = reading(properties, 'rated-current');
	const watts = reading(properties, 'rated-power');
	if (currentA !== null) return [{ currentA, ...(watts !== null ? { watts } : {}) }];
	return watts !== null ? fromWatts(watts, circuit) : [];
}

function atWatts(variants: LoadVariant[], watts: number, circuit: Circuit): LoadVariant[] {
	const known = variants.filter((variant) => variant.voltage !== undefined);
	if (known.length === 0) return fromWatts(watts, circuit);
	return known.map((variant) => ({ ...variant, currentA: roundAmps(watts / (variant.voltage as number)), watts }));
}

export type LoadResult = { ok: true; requests: EngineLoad[] } | { ok: false; error: string };

/** Turns a list of named loads into what the engine sizes them from. */
export function loadRequests(loads: LoadRequest[], circuit: Circuit, palette: Map<string, PaletteEntry>, libraries: Map<string, ComponentLibrary>): LoadResult {
	const requests: EngineLoad[] = [];
	const circuitName = circuit === 'dc' ? 'DC' : 'AC';
	for (const load of loads) {
		const label = load.label?.trim() || undefined;
		const watts = load.watts !== undefined && Number.isFinite(load.watts) && load.watts > 0 ? load.watts : undefined;
		if (load.componentId === CUSTOM_APPLIANCE) {
			if (!label || watts === undefined) return { ok: false, error: `A custom ${circuitName} load needs a label and its watts.` };
			requests.push({ componentId: CUSTOM_APPLIANCE, label, archetype: CUSTOM_ARCHETYPE[circuit], variants: fromWatts(watts, circuit) });
			continue;
		}
		const entry = palette.get(load.componentId);
		const actual = entry ? loadCircuit(load.componentId, entry.ports.map((port) => port.type)) : null;
		if (!entry || actual === null) return { ok: false, error: `${load.componentId} is not a load the generator can wire.` };
		if (actual !== circuit) {
			const name = (value: string): string => (value === 'ac' ? 'an AC' : 'a DC');
			return { ok: false, error: `${load.componentId} is ${name(actual)} load, not ${name(circuit)} one.` };
		}
		const known = variantsOf(entry, libraries.get(load.componentId), circuit);
		const variants = watts !== undefined ? atWatts(known, watts, circuit) : known;
		if (variants.length === 0) return { ok: false, error: `${load.componentId} has no rated current or power to size it from; give its watts.` };
		requests.push({ componentId: load.componentId, ...(load.modelId ? { modelId: load.modelId } : {}), ...(label ? { label } : {}), variants });
	}
	return { ok: true, requests };
}
