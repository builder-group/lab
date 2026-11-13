import type { CatalogModel, ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DesignPlan, PartAlternative, PartRole } from '../plan';
import { isGenericPart } from './builds';
import type { Design } from './design';
import table from './builds-data.json';
import data from './questions-data.json';

/** What's fitted in a role, as the summary and the chooser show it. */
export interface FittedPart {
	role: PartRole;
	componentId: string;
	modelId: string;
	name: string;
	brand: string;
	rating: PartRating;
	summary?: string;
	isInverterCharger?: boolean;
	chargesSolar?: boolean;
}

export interface PartRating {
	count?: number;
	unitAh?: number;
	totalAh?: number;
	continuousW?: number;
	chargerA?: number;
	amps?: number;
	panelW?: number;
	totalW?: number;
	units?: number;
	ways?: number;
	maxA?: number;
	connections?: number;
}

/** An entry of the engine's list, with what the chooser needs to show it. */
export interface PartEntry extends PartAlternative, Record<string, unknown> {
	role: PartRole;
	name: string;
	brand: string;
	summary?: string;
	inBasePool: boolean;
	generic: boolean;
	amps?: number;
	totalAh?: number;
	count?: number;
	unitAh?: number;
	unitVoltage?: number;
	series?: number;
	parallel?: number;
	continuousW?: number;
	chargerA?: number | null;
	totalW?: number;
	panelW?: number;
	maxVoc?: number;
	maxA?: number;
	units?: number;
	ways?: number;
	branches?: number;
	bars?: boolean;
	connections?: number;
	strings?: number;
	neededA?: number;
	fused?: boolean;
	combo?: boolean;
}

export type PartEntries = Record<PartRole, PartEntry[]>;

export interface PartsCatalogue {
	entry: (componentId: string) => PaletteEntry | undefined;
	library: (componentId: string) => ComponentLibrary | undefined;
}

export const PART_ROLES: PartRole[] = ['bank', 'inverter', 'acdc', 'dcdc', 'mppt', 'panel', 'distributor', 'feed'];
export const ROLE_BRAND_ROLES: PartRole[] = ['bank', 'inverter', 'acdc', 'dcdc', 'mppt', 'panel'];
export const ROLE_UNITS: Record<PartRole, string> = { bank: 'Ah', inverter: 'W', acdc: 'A', dcdc: 'A', mppt: 'A', panel: 'W', distributor: 'A', feed: 'batteries' };
const ROLE_NAMES: Record<PartRole, string> = { bank: 'Battery', inverter: 'Inverter', acdc: 'Mains charger', dcdc: 'DC-DC charger', mppt: 'Solar controller', panel: 'Solar panels', distributor: 'Busbar', feed: 'Power in' };
export const ROLE_WORDS: Record<PartRole, string> = { bank: 'battery', inverter: 'inverter', acdc: 'mains charger', dcdc: 'DC-DC charger', mppt: 'solar controller', panel: 'solar panel', distributor: 'busbar', feed: 'power in' };

/** Which of the lists feed each role. */
const BASE_LISTS: Record<PartRole, string[]> = {
	bank: ['batteries'],
	inverter: ['inverters', 'inverterChargers'],
	acdc: ['acdcs'],
	dcdc: ['dcdcs', 'combos'],
	mppt: ['mppts'],
	panel: ['panels'],
	distributor: ['distributors', 'bars'],
	feed: ['distributors', 'bars']
};

const brandLabel = new Map(data.brands.map((brand) => [brand.id, brand.displayName]));
const OTHER_LABELS = data.brandLabels as Record<string, string>;
export const brandName = (brand: string): string => (brand === 'generic' ? 'Generic' : (brandLabel.get(brand) ?? OTHER_LABELS[brand] ?? brand));

export const roleName = (part: Pick<FittedPart, 'role' | 'isInverterCharger' | 'chargesSolar'>): string => {
	if (part.isInverterCharger) return 'Inverter/charger';
	if (part.chargesSolar) return 'DC-DC + solar charger';
	return ROLE_NAMES[part.role];
};

const modelOf = (catalogue: PartsCatalogue, componentId: string, modelId: string): CatalogModel | undefined => catalogue.library(componentId)?.models.find((model) => model.id === modelId);

function describePart(catalogue: PartsCatalogue, componentId: string, modelId: string): { name: string; brand: string; summary?: string } {
	const model = modelOf(catalogue, componentId, modelId);
	return { name: model?.name ?? modelId, ...(model?.summary ? { summary: model.summary } : {}), brand: catalogue.entry(componentId)?.brand ?? 'generic' };
}

const BUSBARS_NAME = 'Positive and negative busbars';
const NO_FEED_NAME = 'None: the batteries land on the Distributor';

export function fittedParts(plan: DesignPlan, catalogue: PartsCatalogue): FittedPart[] {
	const parts: FittedPart[] = [];
	const add = (role: PartRole, source: { componentId: string; modelId?: string | undefined }, rating: PartRating, extra: Partial<FittedPart> = {}) => {
		const modelId = source.modelId ?? '';
		parts.push({ role, componentId: source.componentId, modelId, ...describePart(catalogue, source.componentId, modelId), rating, ...extra });
	};
	const { bank, inverter, acdc, alternator, solar, distributor, bars } = plan;
	add('bank', bank, { count: bank.count, ...(bank.unitAh !== undefined ? { unitAh: bank.unitAh } : {}), totalAh: bank.totalAh });
	if (inverter) add('inverter', inverter, { continuousW: inverter.continuousW, ...(inverter.chargerA != null ? { chargerA: inverter.chargerA } : {}) }, { isInverterCharger: plan.acTopology === 'inverter-charger' });
	if (acdc) add('acdc', acdc, { amps: acdc.amps });
	if (alternator) add('dcdc', alternator.dcdc, { amps: alternator.dcdc.amps }, alternator.chargesSolar ? { chargesSolar: true } : {});
	if (solar) {
		add('panel', solar.array, { ...(solar.array.panelW !== undefined ? { panelW: solar.array.panelW } : {}), count: solar.array.count, totalW: solar.array.totalW });
		if (solar.mppt) add('mppt', solar.mppt, { amps: solar.mppt.amps });
	}
	if (distributor?.componentId) {
		add('distributor', { componentId: distributor.componentId, modelId: distributor.modelId }, { ...(distributor.units !== undefined ? { units: distributor.units } : {}), ...(distributor.ways !== undefined ? { ways: distributor.ways } : {}) });
		const { feed } = distributor;
		if (feed) add('feed', feed, { ...(feed.units !== undefined ? { units: feed.units } : {}), ...(feed.connections !== undefined ? { connections: feed.connections } : {}) });
		else add('feed', { componentId: distributor.componentId, modelId: distributor.modelId }, {}, { name: NO_FEED_NAME });
	} else if (bars) {
		const title = catalogue.library(bars.componentId)?.title;
		add('distributor', bars, { maxA: bars.maxA }, title ? { name: `${title}, positive and negative` } : {});
	} else {
		const positive = plan.netlist.instances.find((instance) => instance.role === 'busPos');
		if (positive) add('distributor', positive, {}, { name: BUSBARS_NAME });
	}
	return parts;
}

/** Puts names and pool flags on the engine's lists. `base` is the brand's own parts list. */
export function partEntries(alternatives: Record<PartRole, PartAlternative[]>, base: { candidates: unknown }, catalogue: PartsCatalogue, fitted: { role: PartRole; componentId: string; modelId: string }[]): PartEntries {
	const lists = base.candidates as Record<string, { componentId: string }[]>;
	const inBase = (role: PartRole, componentId: string): boolean => BASE_LISTS[role].some((key) => lists[key]?.some((part) => part.componentId === componentId));
	return Object.fromEntries(
		PART_ROLES.map((role) => [
			role,
			(alternatives[role] ?? []).map((part): PartEntry => ({
				...part,
				role,
				...describePart(catalogue, part.componentId, part.modelId),
				inBasePool: inBase(role, part.componentId),
				generic: isGenericPart(part.componentId) || part.none === true,
				chosen: fitted.some((other) => other.role === role && other.componentId === part.componentId && other.modelId === part.modelId)
			}))
		])
	) as PartEntries;
}

/** A part's size, the one number parts in a role compare by. */
export function figureOf(entry: PartEntry): number {
	switch (entry.role) {
		case 'bank':
			return entry.totalAh ?? 0;
		case 'inverter':
			return entry.continuousW ?? 0;
		case 'panel':
			return entry.totalW ?? 0;
		case 'distributor':
			return entry.maxA ?? 0;
		case 'feed':
			return (entry.units ?? 0) * (entry.connections ?? 0);
		default:
			return entry.amps ?? 0;
	}
}

export interface Need {
	figure: number;
	source: 'answers' | 'smallest';
}

function answerFor(role: PartRole, design: Design): number | null {
	switch (role) {
		case 'bank':
			return design.bank.chosen.ah;
		case 'inverter':
			return design.inverter.chosenW || null;
		case 'acdc':
			return design.shore?.chargerA ?? null;
		case 'dcdc':
			return design.dcdc?.amps ?? null;
		case 'panel':
			return design.solar?.chosen.watts ?? null;
		default:
			return null;
	}
}

/** What this system asks of a role, or failing that the smallest part that does the job. */
export function needOf(role: PartRole, design: Design | null, entries: PartEntry[]): Need | null {
	if (role === 'feed') {
		const strings = entries.find((entry) => entry.role === 'feed')?.strings;
		return strings == null ? null : { figure: strings, source: 'answers' };
	}
	if (role === 'distributor') {
		const neededA = entries.find((entry) => entry.role === 'distributor')?.neededA;
		return neededA == null ? null : { figure: Math.ceil(neededA), source: 'answers' };
	}
	const asked = design ? answerFor(role, design) : null;
	if (asked != null) return { figure: asked, source: 'answers' };
	const fits = entries.filter((entry) => entry.meets);
	return fits.length === 0 ? null : { figure: Math.min(...fits.map(figureOf)), source: 'smallest' };
}

const RIGHT_SIZE_MARGIN = 1.35;

/** What fits without being far bigger than the smallest that does. */
export function rightSized(entries: PartEntry[]): Set<PartEntry> {
	const fits = entries.filter((entry) => entry.meets);
	if (fits.length === 0) return new Set();
	const smallest = Math.min(...fits.map(figureOf));
	return new Set(fits.filter((entry) => figureOf(entry) <= smallest * RIGHT_SIZE_MARGIN));
}

export type Fit = 'right' | 'headroom' | 'small';
export const FIT_NAMES: Record<Fit, string> = { right: 'Right-sized', headroom: 'More than you need', small: 'Too small' };
export const FIT_ORDER: Fit[] = ['right', 'headroom', 'small'];

const PANEL_FACES = table.panelFaces as Record<string, { length: number; width: number }>;
const faceOf = (entry: { componentId: string; modelId: string }): { length: number; width: number } | null => PANEL_FACES[`${entry.componentId}/${entry.modelId}`] ?? null;

function arrayArea(entry: PartEntry): number | null {
	const face = faceOf(entry);
	return face ? ((entry.count ?? 1) * face.length * face.width) / 1e6 : null;
}

const WATTS_PER_SQUARE_METRE = 200;

/** The roof an array of this size takes, from the smallest listed array that fits. */
export function roofNeed(entries: PartEntry[] | undefined, watts: number): { m2: number; panels: { count: number; face: { length: number; width: number } } | null } {
	let best: { m2: number; panels: { count: number; face: { length: number; width: number } } } | null = null;
	for (const entry of entries ?? []) {
		const face = entry.meets ? faceOf(entry) : null;
		if (!face) continue;
		const m2 = ((entry.count ?? 1) * face.length * face.width) / 1e6;
		if (!best || m2 < best.m2) best = { m2, panels: { count: entry.count ?? 1, face } };
	}
	return best ?? { m2: watts / WATTS_PER_SQUARE_METRE, panels: null };
}

export const areaText = (m2: number): string => `${m2 < 10 ? Number(m2.toFixed(1)) : Math.round(m2)} m²`;
export const faceText = (face: { length: number; width: number }): string => `${face.length} × ${face.width} mm`;

export interface BrandGroup {
	brand: string;
	components: { componentId: string; label: string; pick: PartEntry }[];
}

/** One line per range that fits, grouped by make, the system's own brand first. */
export function brandGroups(entries: PartEntry[], brand: string, catalogue: PartsCatalogue, order: Map<string, number>): BrandGroup[] {
	const smallest = new Map<string, PartEntry>();
	for (const entry of entries) {
		if (entry.generic || !entry.meets) continue;
		const held = smallest.get(entry.componentId);
		if (!held || figureOf(entry) < figureOf(held)) smallest.set(entry.componentId, entry);
	}
	const position = (componentId: string): number => order.get(componentId) ?? Number.MAX_SAFE_INTEGER;
	const groups = new Map<string, BrandGroup['components']>();
	for (const pick of [...smallest.values()].sort((a, b) => position(a.componentId) - position(b.componentId))) {
		const row = { componentId: pick.componentId, label: componentName(catalogue, pick.componentId), pick };
		groups.set(pick.brand, [...(groups.get(pick.brand) ?? []), row]);
	}
	const brandIds = data.brands.map((candidate) => candidate.id);
	const rank = (id: string): number => {
		if (id === brand) return -1;
		const at = brandIds.indexOf(id);
		return at < 0 ? brandIds.length : at;
	};
	return [...groups].map(([id, components]) => ({ brand: id, components })).sort((a, b) => rank(a.brand) - rank(b.brand) || brandName(a.brand).localeCompare(brandName(b.brand)));
}

const FOLD_AFTER = 5;

export function foldGroups(groups: BrandGroup[], brand: string): { shown: BrandGroup[]; hidden: BrandGroup[] } {
	const shown = groups.filter((group, index) => index < FOLD_AFTER || group.brand === brand);
	const hidden = groups.filter((group) => !shown.includes(group));
	return hidden.length > 1 ? { shown, hidden } : { shown: [...groups], hidden: [] };
}

export const componentName = (catalogue: PartsCatalogue, componentId: string): string => catalogue.entry(componentId)?.label ?? catalogue.library(componentId)?.title ?? componentId;

export function smallestGeneric(entries: PartEntry[]): PartEntry | null {
	let best: PartEntry | null = null;
	for (const entry of entries) if (entry.generic && entry.meets && (!best || figureOf(entry) < figureOf(best))) best = entry;
	return best;
}

export const isCombo = (entry: PartEntry): boolean => (entry.role === 'dcdc' && entry.combo === true) || (entry.role === 'inverter' && entry.chargerA != null);

export function ratingText(rating: PartRating): string {
	const ofUnits = (units: number, count: number, word: string): string => (units > 1 ? `${units} × ${count} ${word}` : `${count} ${word}`);
	if (rating.unitAh != null) return rating.count && rating.count > 1 ? `${rating.count} × ${rating.unitAh} Ah` : `${rating.unitAh} Ah`;
	if (rating.continuousW != null) return `${rating.continuousW} W`;
	if (rating.panelW != null) return rating.count && rating.count > 1 ? `${rating.count} × ${rating.panelW} W` : `${rating.panelW} W`;
	if (rating.ways != null) return ofUnits(rating.units ?? 1, rating.ways, 'ways');
	if (rating.maxA != null) return `${rating.maxA} A`;
	if (rating.connections != null) return ofUnits(rating.units ?? 1, rating.connections, 'batteries');
	return rating.amps != null ? `${rating.amps} A` : '';
}

const wiring = (entry: PartEntry, word: 'batteries' | 'panels'): { label: string; value: string }[] => {
	const series = entry.series ?? 1;
	const parallel = entry.parallel ?? 1;
	if (series > 1 && parallel > 1) return [{ label: 'Wired', value: `${parallel} parallel strings of ${series} ${word} each` }];
	if (series > 1) return [{ label: 'Wired', value: `${series} in series` }];
	return parallel > 1 ? [{ label: 'Wired', value: `${parallel} in parallel` }] : [];
};

/** The figures under a part in the parts list. */
export function specRows(entry: PartEntry): { label: string; value: string }[] {
	const count = entry.count ?? 1;
	switch (entry.role) {
		case 'bank':
			return [{ label: 'Each battery', value: `${entry.unitAh} Ah at ${entry.unitVoltage} V` }, { label: 'Bank', value: count > 1 ? `${count} × ${entry.unitAh} Ah = ${entry.totalAh} Ah` : `${entry.totalAh} Ah` }, ...wiring(entry, 'batteries')];
		case 'inverter':
			return [{ label: 'Continuous output', value: `${entry.continuousW} W` }, ...(entry.chargerA != null ? [{ label: 'Built-in charger', value: `${entry.chargerA} A` }] : [])];
		case 'panel': {
			const face = faceOf(entry);
			const area = arrayArea(entry);
			return [
				{ label: 'Each panel', value: `${entry.panelW} W` },
				...(face ? [{ label: 'Panel size', value: faceText(face) }] : []),
				{ label: 'Array', value: count > 1 ? `${count} × ${entry.panelW} W = ${entry.totalW} W` : `${entry.totalW} W` },
				...(area !== null ? [{ label: 'Roof space', value: areaText(area) }] : []),
				...wiring(entry, 'panels')
			];
		}
		case 'mppt':
			return [{ label: 'Charge current', value: `${entry.amps} A` }, { label: 'Array voltage limit', value: `${entry.maxVoc} V` }];
		case 'feed':
			if (entry.none) return [{ label: 'Batteries', value: 'On the Distributor’s own bus studs, behind a main fuse' }];
			return [
				{ label: 'Battery connections', value: (entry.units ?? 1) > 1 ? `${entry.units} × ${entry.connections}, bolted together` : `${entry.connections}` },
				{ label: 'Fuses', value: entry.fused ? 'A Class-T fuse on each, so no main fuse of its own' : 'None: each battery keeps a fuse of its own' }
			];
		case 'distributor':
			if (entry.bars) return [{ label: 'Busbar rating', value: `${entry.maxA} A each` }, { label: 'Branches', value: `${entry.branches}, each on its own fuse or breaker` }];
			return [
				{ label: 'Fused ways', value: (entry.units ?? 1) > 1 ? `${entry.units} × ${entry.ways} ways, bolted together` : `${entry.ways} ways` },
				{ label: 'Branches', value: `${entry.branches}, each on its own way` },
				{ label: 'Busbar rating', value: `${entry.maxA} A` }
			];
		default:
			return [{ label: 'Charge current', value: `${entry.amps} A` }];
	}
}

export interface Cell {
	text: string;
	value: number | null;
	tick?: boolean;
}

export interface Column {
	key: string;
	label: string;
	width: string;
	read: (entry: PartEntry, catalogue: PartsCatalogue) => Cell;
}

const EMPTY_CELL: Cell = { text: '—', value: null };
const withUnit = (value: number | null | undefined, unit: string): Cell => (value == null ? EMPTY_CELL : { text: `${value} ${unit}`, value });
const eachCell = (count: number | undefined, each: number | undefined, unit: string): Cell => (each == null ? EMPTY_CELL : { text: (count ?? 1) > 1 ? `${count} × ${each} ${unit}` : `${each} ${unit}`, value: each });
const CHARGE: Column = { key: 'charge', label: 'Charge', width: '4.75rem', read: (entry) => withUnit(entry.amps, 'A') };

function outputsCell(entry: PartEntry, catalogue: PartsCatalogue): Cell {
	const model = modelOf(catalogue, entry.componentId, entry.modelId);
	const value = Number.parseFloat(String((model?.resolved?.properties ?? model?.properties ?? []).find((property) => property.id === 'outputs')?.value ?? ''));
	return Number.isFinite(value) && value > 0 ? { text: String(value), value } : EMPTY_CELL;
}

export const COLUMNS: Record<PartRole, Column[]> = {
	bank: [
		{ key: 'bank', label: 'Bank', width: '4.5rem', read: (entry) => withUnit(entry.totalAh, 'Ah') },
		{ key: 'each', label: 'Each', width: '5.75rem', read: (entry) => eachCell(entry.count, entry.unitAh, 'Ah') }
	],
	inverter: [
		{ key: 'output', label: 'Output', width: '4.75rem', read: (entry) => withUnit(entry.continuousW, 'W') },
		{ key: 'charger', label: 'Charger', width: '5.25rem', read: (entry) => withUnit(entry.chargerA, 'A') }
	],
	dcdc: [CHARGE, { key: 'solar', label: 'Solar input', width: '7rem', read: (entry) => (entry.combo ? { text: 'Takes solar', value: 1, tick: true } : EMPTY_CELL) }],
	mppt: [CHARGE, { key: 'pv', label: 'PV limit', width: '5.75rem', read: (entry) => withUnit(entry.maxVoc, 'V') }],
	panel: [
		{ key: 'array', label: 'Array', width: '4.5rem', read: (entry) => withUnit(entry.totalW, 'W') },
		{ key: 'each', label: 'Each', width: '5.5rem', read: (entry) => eachCell(entry.count, entry.panelW, 'W') },
		{
			key: 'roof',
			label: 'Roof',
			width: '4.25rem',
			read: (entry) => {
				const area = arrayArea(entry);
				return area === null ? EMPTY_CELL : { text: areaText(area), value: area };
			}
		}
	],
	acdc: [CHARGE, { key: 'output-count', label: 'Outputs', width: '5.25rem', read: outputsCell }],
	distributor: [
		{ key: 'rating', label: 'Bar', width: '4.75rem', read: (entry) => withUnit(entry.maxA, 'A') },
		{ key: 'ways', label: 'Fused ways', width: '6.5rem', read: (entry) => (entry.bars ? EMPTY_CELL : eachCell(entry.units, entry.ways, 'ways')) }
	],
	feed: [
		{
			key: 'batteries',
			label: 'Batteries',
			width: '5.75rem',
			read: (entry) => (entry.none ? EMPTY_CELL : { text: (entry.units ?? 1) > 1 ? `${entry.units} × ${entry.connections}` : `${entry.connections}`, value: (entry.units ?? 0) * (entry.connections ?? 0) })
		},
		{ key: 'fused', label: 'Fused', width: '4.5rem', read: (entry) => (entry.fused ? { text: 'Fused', value: 1, tick: true } : EMPTY_CELL) }
	]
};

export interface SortOrder {
	key: string;
	dir: 1 | -1;
}

export const FIT_SORT: SortOrder = { key: 'fit', dir: 1 };
const TEXT_KEYS = new Set(['model', 'brand']);

export function nextSort(current: SortOrder, key: string): SortOrder {
	if (key === 'fit') return FIT_SORT;
	if (current.key === key) return { key, dir: current.dir === 1 ? -1 : 1 };
	return { key, dir: TEXT_KEYS.has(key) ? 1 : -1 };
}

/** The chooser's sort, with parts lacking a figure last and size breaking ties. */
export function sortEntries(entries: PartEntry[], order: SortOrder, catalogue: PartsCatalogue): PartEntry[] {
	const columns = COLUMNS[entries[0]?.role ?? 'bank'];
	const column = columns.find((candidate) => candidate.key === order.key);
	const valueOf = (entry: PartEntry): string | number | null => {
		switch (order.key) {
			case 'fit':
				return figureOf(entry);
			case 'model':
				return entry.name.toLowerCase();
			case 'brand':
				return brandName(entry.brand).toLowerCase();
			default:
				return column ? column.read(entry, catalogue).value : null;
		}
	};
	return entries
		.map((entry) => ({ entry, value: valueOf(entry) }))
		.sort((a, b) => {
			if (a.value == null || b.value == null) {
				if (a.value != null) return -1;
				if (b.value != null) return 1;
			} else if (a.value !== b.value) {
				return (a.value < b.value ? -1 : 1) * order.dir;
			}
			return figureOf(a.entry) - figureOf(b.entry);
		})
		.map(({ entry }) => entry);
}

/** Rows gathered per range, the system's own brand first. */
export function byComponent(entries: PartEntry[], brand: string): { componentId: string; brand: string; entries: PartEntry[] }[] {
	const blocks = new Map<string, { componentId: string; brand: string; entries: PartEntry[] }>();
	for (const entry of entries) {
		const block = blocks.get(entry.componentId);
		if (block) block.entries.push(entry);
		else blocks.set(entry.componentId, { componentId: entry.componentId, brand: entry.brand, entries: [entry] });
	}
	const own = (block: { brand: string }): number => (block.brand === brand ? 0 : 1);
	return [...blocks.values()].sort((a, b) => own(a) - own(b) || (own(a) === 0 ? 0 : brandName(a.brand).localeCompare(brandName(b.brand))));
}

export function matchesSearch(entry: PartEntry, text: string): boolean {
	const query = text.trim().toLowerCase();
	return !query || [entry.name, entry.summary ?? '', brandName(entry.brand), entry.componentId, entry.modelId].join(' ').toLowerCase().includes(query);
}

export function datasheetOf(entry: PartEntry, catalogue: PartsCatalogue): { url: string; kind: 'datasheet' | 'product page' } | null {
	const sheet = modelOf(catalogue, entry.componentId, entry.modelId)?.datasheetUrl;
	if (sheet) return { url: sheet, kind: 'datasheet' };
	const page = catalogue.library(entry.componentId)?.brandUrl;
	return page ? { url: page, kind: 'product page' } : null;
}

/** Lines saying what a unit that does two jobs replaces. */
export function comboNotes(fitted: FittedPart[], catalogue: PartsCatalogue): string[] {
	return fitted.flatMap((part) => {
		const generic = isGenericPart(part.componentId);
		if (part.isInverterCharger) return [generic ? 'The inverter/charger also charges from shore power, so the design needs no separate mains charger.' : `${componentName(catalogue, part.componentId)} also charges from shore power, so the design needs no separate mains charger.`];
		if (part.chargesSolar) return [generic ? 'The DC-DC charger also takes the solar, so the design needs no separate controller.' : `${componentName(catalogue, part.componentId)} also takes the solar, so the design needs no separate controller.`];
		return [];
	});
}

export const BUSBAR_PART = { componentId: 'busbar', modelId: 'busbar-dc-pos' };
