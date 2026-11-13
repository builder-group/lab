import type { DesignData, SystemSpec } from '../plan';
import table from './builds-data.json';

type CandidateList = { componentId: string; modelId?: string; [key: string]: unknown }[];
type Candidates = Record<string, CandidateList>;
type Parts = Record<string, { componentId: string; modelId?: string } | unknown>;

const FAMILIES = table.buildFamilies as Record<string, string[]>;
const COMPONENT_FAMILIES = table.componentFamilies as Record<string, string[]>;
const DEFAULT_PARTS = new Set(Object.values(table.defaults));
const GENERIC_PARTS = new Set(table.genericParts);
/** Lists every system gets, whatever it's for. */
const UNFILTERED_LISTS = new Set(['alternators', 'isolators', 'converters']);
/** The engine reads a missing list as none, and an empty one as a mistake. */
const OPTIONAL_LISTS = new Set(['combos', 'distributors', 'bars']);

/** Whether a part counts as generic: unbranded, and sized the same whichever make gets bought. */
export const isGenericPart = (componentId: string): boolean => GENERIC_PARTS.has(componentId);

export function suitsBuild(componentId: string, buildType: string): boolean {
	const families = COMPONENT_FAMILIES[componentId];
	if (!families || families.length === 0) return true;
	const wanted = FAMILIES[buildType] ?? [];
	return families.some((family) => wanted.includes(family));
}

function partsForBuild(parts: Parts, buildType: string | undefined, acSource: SystemSpec['acSource'], acVoltage: number): Parts {
	const { shoreInlet: _inlet, shoreSource: _source, ...rest } = parts;
	const acParts = (table.acParts as Record<string, Record<string, Parts>>)[acSource ?? 'shore']?.[String(acVoltage)] ?? {};
	const next: Parts = { ...rest, ...acParts };
	if (!buildType) return next;
	const shunt = (parts['shunt'] as { componentId: string }).componentId;
	const monitor = (parts['monitor'] as { componentId: string } | undefined)?.componentId;
	if (shunt === table.defaults.shunt || (suitsBuild(shunt, buildType) && (!monitor || suitsBuild(monitor, buildType)))) return next;
	return { ...next, shunt: { componentId: table.defaults.shunt }, monitor: { componentId: table.defaults.monitor }, monitorLink: table.genericLink };
}

interface SchemaProperty {
	id: string;
	name: string;
	value: string;
	visible: boolean;
	isDefault?: boolean;
}

/** Figures that can be one value or a range: a range drops the single value. */
const RANGED = new Set(['system-voltage', 'dc-input-voltage', 'dc-output-voltage', 'ac-input-voltage', 'ac-output-voltage', 'max-pv-voltage', 'pv-voltage', 'operating-voltage']);
const SCHEMAS = table.schemas as Record<string, SchemaProperty[]>;
const rangeBase = (id: string): { base: string; end: 'min' | 'max' } | null => {
	const match = /^(.*)-(min|max)$/.exec(id);
	return match ? { base: match[1] as string, end: match[2] as 'min' | 'max' } : null;
};

/** A part's own full list of figures, added to what its model gives. */
export function fillSchemaProperties<P extends { id: string; name: string }>(componentId: string, properties: P[]): (P | SchemaProperty)[] {
	const schema = SCHEMAS[componentId];
	if (!schema?.length) return properties;
	const ranges = (list: { id: string }[], end: 'min' | 'max') => new Set(list.flatMap((property) => (rangeBase(property.id)?.end === end ? [rangeBase(property.id)?.base as string] : [])));
	const has = new Set(properties.filter((property) => !rangeBase(property.id)).map((property) => property.id));
	const minHere = ranges(properties, 'min');
	const maxHere = ranges(properties, 'max');
	const minSchema = ranges(schema, 'min');
	const maxSchema = ranges(schema, 'max');
	const schemaRanged = new Set([...minSchema].filter((base) => maxSchema.has(base)));
	const collapsed = new Set<string>();
	for (const base of minHere) if (maxHere.has(base) && has.has(base)) collapsed.add(base);
	for (const base of schemaRanged) if (has.has(base) && RANGED.has(base)) collapsed.add(base);
	const kept = collapsed.size === 0 ? properties : properties.filter((property) => !collapsed.has(property.id));
	const ids = new Set(kept.map((property) => property.id));
	const names = new Set(kept.map((property) => property.name.toLowerCase()));
	const rangedHere = new Set(kept.flatMap((property) => rangeBase(property.id)?.base ?? []));
	const added = schema.filter((property) => {
		if (schemaRanged.has(property.id) && RANGED.has(property.id)) return false;
		if (rangedHere.has(property.id)) return false;
		return !ids.has(property.id) && !names.has(property.name.toLowerCase());
	});
	return added.length === 0 && kept === properties ? properties : [...kept, ...added];
}

/**
 * The parts list for one kind of system, from the one held for its brand, narrowed by build type.
 * Only a list's own make is narrowed, never its generic fallback.
 */
export function listForBuild(data: DesignData, spec: Pick<SystemSpec, 'buildType' | 'acSource' | 'chemistry' | 'systemVoltage'>, acVoltage: number): DesignData {
	const { buildType, acSource, chemistry, systemVoltage } = spec;
	const parts = partsForBuild(data.parts as Parts, buildType, acSource, acVoltage);
	if (!buildType) return { candidates: data.candidates, parts };
	const isHybrid48 = buildType === 'hybrid' && systemVoltage === 48;
	const hybridList = (table.hybridCandidates as Record<string, CandidateList>)[`${chemistry}-${acVoltage}`] ?? [];
	const candidates: Candidates = {};
	for (const [key, list] of Object.entries(data.candidates as Candidates)) {
		let next = UNFILTERED_LISTS.has(key) ? list : list.filter((part) => DEFAULT_PARTS.has(part.componentId) || suitsBuild(part.componentId, buildType));
		if (isHybrid48 && key === 'inverterChargers') next = next.flatMap((part) => (part.componentId === table.defaults.inverterCharger ? [] : [part])).concat(hybridList);
		if (isHybrid48 && acSource === 'grid' && key === 'inverters') next = next.filter((part) => part.componentId !== table.defaults.inverter);
		if (next.length > 0 || !OPTIONAL_LISTS.has(key)) candidates[key] = next;
	}
	return { candidates, parts };
}
