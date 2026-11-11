import { sizeBank } from '@/modules/calculators/logic/battery-bank';
import { firstAcSource, hasAcSource, normalizeSources, type ChargingSource } from '@/modules/calculators/logic/charging';
import { chargerLimits, DCDC_CHEMISTRIES } from '@/modules/calculators/logic/dcdc';
import { DOD_BY_CHEMISTRY, energyBudget, INVERTER_EFFICIENCY, usableCapacity } from '@/modules/calculators/logic/energy-budget';
import { INVERTER_RUNGS, inverterWattsNeeded, sizeInverter } from '@/modules/calculators/logic/inverter';
import { shoreCharge } from '@/modules/calculators/logic/shore';
import { solarChargeTime } from '@/modules/calculators/logic/solar-array';
import type { PinnedPart, PartRole, SystemSpec } from '../plan';
import data from './questions-data.json';

export type BuildType = 'van' | 'boat' | 'off-grid' | 'hybrid';
export type UsageLevel = 'light' | 'typical' | 'heavy';
export type Circuit = 'dc' | 'ac';
export type Chemistry = 'lithium' | 'agm';
export type Season = 'summer' | 'spring-autumn' | 'all-year';
export type RegionId = (typeof data.regions)[number]['id'];

export const BUILD_TYPES: BuildType[] = ['van', 'boat', 'off-grid', 'hybrid'];
export const SEASONS: Season[] = ['summer', 'spring-autumn', 'all-year'];
export const CUSTOM_APPLIANCE = 'custom-component';

export interface ApplianceOption {
	componentId: string;
	label: string;
	circuit: Circuit;
	watts: number;
	catalogueWatts: number | null;
	hoursPerDay: number;
	qty: number;
	acVoltages: number[];
}

export interface Appliance {
	id: string;
	label: string;
	circuit: Circuit;
	componentId: string;
	watts: number;
	hoursPerDay: number;
	qty: number;
	catalogueWatts: number | null;
}

export interface Site {
	label: string;
	region: string;
	matched: boolean;
}

export interface ChargingAnswers {
	solar: boolean;
	alternator: boolean;
	shore: boolean;
	generator: boolean;
	grid: boolean;
	site: Site;
	seasons: Season;
	sunHours: number | null;
	alternatorAmps: number | null;
}

export interface Choices {
	systemVoltage: number | null;
	bankAh: number | null;
	solarW: number | null;
	inverterW: number | null;
	dcdcA: number | null;
	chargerA: number | null;
	monitoring: boolean | null;
}

export interface LoadTotals {
	dc: { watts: number; whPerDay: number };
	ac: { watts: number; whPerDay: number };
}

export interface Answers {
	buildType: BuildType;
	brand: string;
	chemistry: Chemistry;
	acVoltage: number;
	appliances: Appliance[];
	charging: ChargingAnswers;
	chargingTouched: boolean;
	starterLevel: UsageLevel | null;
	highPowerTogether: boolean;
	choices: Choices;
	pins: Partial<Record<PartRole, PinnedPart>>;
	loadTotals?: LoadTotals | null;
	listBeforeTotals?: { appliances: Appliance[]; starterLevel: UsageLevel | null } | null;
}

export interface Issue {
	severity: 'warning' | 'error';
	message: string;
}

const OPTIONS = data.options as ApplianceOption[];
const OPTION_BY_ID = new Map(OPTIONS.map((option) => [option.componentId, option]));
const REGIONS = new Map(data.regions.map((region) => [region.id, region]));
const DEFAULT_REGION = 'uk';
const DEFAULT_SEASON: Season = 'summer';

export const REGION_LIST = data.regions;
export const regionName = (id: string): string => (REGIONS.get(id) ?? REGIONS.get(DEFAULT_REGION))?.name ?? id;

const SEASON_LABELS: Record<Season, { label: string; phrase: string }> = {
	summer: { label: 'Summer', phrase: 'in summer' },
	'spring-autumn': { label: 'Spring to autumn', phrase: 'spring to autumn' },
	'all-year': { label: 'All year', phrase: 'all year' }
};
export const seasonLabel = (season: Season): string => SEASON_LABELS[season].label;
export const seasonPhrase = (season: Season): string => SEASON_LABELS[season].phrase;

export function regionHours(region: string, season: Season): number {
	const hours = (REGIONS.get(region) ?? (REGIONS.get(DEFAULT_REGION) as NonNullable<ReturnType<typeof REGIONS.get>>)).hours;
	return season === 'summer' ? hours.summer : season === 'spring-autumn' ? hours.shoulder : hours.winter;
}

// Appliances

let nextApplianceId = 0;
const applianceId = (): string => {
	nextApplianceId += 1;
	return `appliance-${Date.now().toString(36)}-${nextApplianceId.toString(36)}`;
};

export function applianceFrom(option: Omit<ApplianceOption, 'acVoltages'>): Appliance {
	return { id: applianceId(), label: option.label, circuit: option.circuit, componentId: option.componentId, watts: option.watts, hoursPerDay: option.hoursPerDay, qty: option.qty, catalogueWatts: option.catalogueWatts };
}

export function customAppliance(label: string, watts: number, circuit: Circuit, hoursPerDay: number): Appliance {
	return { id: applianceId(), label, circuit, componentId: CUSTOM_APPLIANCE, watts, hoursPerDay, qty: 1, catalogueWatts: null };
}

/** What a picker lists first for this build, in order. */
export function suggestedAppliances(buildType: BuildType, acVoltage?: number): ApplianceOption[] {
	return data.suggested[buildType]
		.flatMap((componentId) => OPTION_BY_ID.get(componentId) ?? [])
		.filter((option) => acVoltage === undefined || option.circuit !== 'ac' || option.acVoltages.includes(acVoltage));
}

export function otherAppliances(exclude: Set<string>): ApplianceOption[] {
	return data.others.flatMap((componentId) => OPTION_BY_ID.get(componentId) ?? []).filter((option) => !exclude.has(option.componentId));
}

export function starterAppliances(buildType: BuildType, level: UsageLevel): Appliance[] {
	return (data.starters[buildType][level] as Omit<Appliance, 'id'>[]).map((row) => ({ ...row, id: applianceId() }));
}

export const hasNoWatts = (appliance: Appliance): boolean => !(appliance.watts > 0);
const wired = (appliances: Appliance[]): Appliance[] => appliances.filter((appliance) => !hasNoWatts(appliance));

export function totalsOf(appliances: Appliance[]): LoadTotals {
	const total = (circuit: Circuit) => {
		const rows = appliances.filter((appliance) => appliance.circuit === circuit && !hasNoWatts(appliance));
		return {
			watts: Math.round(rows.reduce((sum, row) => sum + row.watts * row.qty, 0)),
			whPerDay: Math.round(rows.reduce((sum, row) => sum + row.watts * row.qty * row.hoursPerDay, 0))
		};
	};
	return { dc: total('dc'), ac: total('ac') };
}

const TOTAL_LABELS: Record<Circuit, string> = { dc: 'DC loads', ac: 'AC loads' };

function rowsFromTotals(totals: LoadTotals): Appliance[] {
	return (['dc', 'ac'] as const).flatMap((circuit) => {
		const { watts, whPerDay } = totals[circuit];
		if (!(watts > 0)) return [];
		return [{ id: `loads-${circuit}`, label: TOTAL_LABELS[circuit], circuit, componentId: CUSTOM_APPLIANCE, watts, hoursPerDay: Math.min(24, whPerDay / watts), qty: 1, catalogueWatts: null }];
	});
}

const MAX_DC_APPLIANCES = 30;
const MAX_AC_APPLIANCES = 8;
export const rowLabel = (appliance: Appliance): string => (appliance.qty > 1 ? `${appliance.label} ×${appliance.qty}` : appliance.label);

/** What stops a list being built. */
export function rowIssues(appliances: Appliance[]): string[] {
	const issues: string[] = [];
	const rows = wired(appliances);
	if (rows.filter((row) => row.circuit === 'dc').length > MAX_DC_APPLIANCES) issues.push(`Up to ${MAX_DC_APPLIANCES} DC appliances can be wired; combine some rows.`);
	if (rows.filter((row) => row.circuit === 'ac').length > MAX_AC_APPLIANCES) issues.push(`Up to ${MAX_AC_APPLIANCES} mains appliances can be wired; combine some rows.`);
	if (appliances.some((row) => !row.label.trim())) issues.push('Every appliance needs a name.');
	return issues;
}

export function noWattsNote(appliances: Appliance[]): string | null {
	const names = appliances.filter((row) => row.label.trim() && hasNoWatts(row)).map((row) => row.label.trim());
	if (names.length === 0) return null;
	if (names.length === 1) return `${names[0]} is not in the design until it has its watts.`;
	return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are not in the design until they have their watts.`;
}

// Charging

const DEFAULT_CHARGING: Record<BuildType, Pick<ChargingAnswers, ChargingSource>> = {
	van: { solar: true, alternator: true, shore: true, generator: false, grid: false },
	boat: { solar: true, alternator: true, shore: true, generator: false, grid: false },
	'off-grid': { solar: true, alternator: false, shore: false, generator: true, grid: false },
	hybrid: { solar: true, alternator: false, shore: false, generator: false, grid: true }
};
const AC_SOURCES: ChargingSource[] = ['shore', 'generator', 'grid'];
const CHARGING_KEYS: ChargingSource[] = ['solar', 'alternator', 'shore', 'generator', 'grid'];

/** One mains source at a time: turning one on turns the others off. */
function oneAcSource(patch: Partial<ChargingAnswers>): Partial<ChargingAnswers> {
	const turnedOn = AC_SOURCES.find((source) => patch[source] === true);
	if (!turnedOn) return patch;
	return { ...Object.fromEntries(AC_SOURCES.map((source) => [source, false])), ...patch, [turnedOn]: true };
}

export function effectiveCharging(buildType: BuildType, charging: ChargingAnswers): ChargingAnswers {
	return normalizeSources(buildType, charging);
}

const SUN_LIMITS = { min: 0.5, max: 12 };

export function sunHoursOf(charging: ChargingAnswers): { hours: number; source: 'stated' | 'site' } {
	if (charging.sunHours !== null && Number.isFinite(charging.sunHours)) {
		return { hours: Math.min(Math.max(charging.sunHours, SUN_LIMITS.min), SUN_LIMITS.max), source: 'stated' };
	}
	return { hours: regionHours(charging.site.region, charging.seasons), source: 'site' };
}

// Places

export interface Place {
	name: string;
	region: string;
	kind: string;
	code?: string;
	within?: string;
	aliases?: string[];
}

const PLACES = data.places as Place[];

const normalisePlace = (text: string): string =>
	text
		.normalize('NFD')
		.replace(/\p{M}+/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

const placeKeys = (place: Place): string[] => {
	const names = [place.name, ...(place.aliases ?? [])].map(normalisePlace);
	return [...new Set([...names, ...names.flatMap((name) => (name.startsWith('the ') ? [name.slice(4)] : []))])];
};

const INDEXED_PLACES = PLACES.map((place) => ({ place, keys: placeKeys(place), code: place.code ? normalisePlace(place.code) : null }));

function placeRank(key: string, query: string): number | null {
	if (key === query) return 0;
	if (key.startsWith(query)) return 1;
	const keyWords = key.split(' ');
	const queryWords = query.split(' ');
	if (!queryWords.every((word) => keyWords.some((part) => part.startsWith(word)))) return null;
	return (keyWords[0] as string).startsWith(queryWords[0] as string) ? 2 : 3;
}

export function searchPlaces(text: string, limit = 8): Place[] {
	const query = normalisePlace(text);
	if (!query) return [];
	const found: { place: Place; rank: number }[] = [];
	for (const entry of INDEXED_PLACES) {
		let rank: number | null = entry.code === query ? 0 : null;
		for (const key of entry.keys) {
			const next = placeRank(key, query);
			if (next !== null && (rank === null || next < rank)) rank = next;
		}
		if (rank !== null) found.push({ place: entry.place, rank });
	}
	found.sort((a, b) => a.rank - b.rank || a.place.name.length - b.place.name.length || a.place.name.localeCompare(b.place.name));
	return found.slice(0, limit).map((entry) => entry.place);
}

export const placesIn = (region: string, limit = 8): Place[] => PLACES.filter((place) => place.region === region).slice(0, limit);

export function exactPlace(text: string): Place | null {
	const query = normalisePlace(text);
	if (!query) return null;
	return INDEXED_PLACES.find((entry) => entry.code === query || entry.keys.includes(query))?.place ?? null;
}

export const siteFrom = (place: Place): Site => ({ label: place.name, region: place.region, matched: true });

function browserCountry(languages: readonly string[] | null): string | null {
	for (const language of languages ?? []) {
		const parts = String(language ?? '').split('-');
		const last = parts.length > 1 ? (parts[parts.length - 1] as string) : '';
		if (/^[a-z]{2}$/i.test(last)) return last.toUpperCase();
	}
	return null;
}

export function defaultSite(languages: readonly string[] | null = typeof navigator === 'undefined' ? null : navigator.languages): Site {
	const code = browserCountry(languages);
	const country = code ? PLACES.find((place) => place.kind === 'country' && place.code === code) : undefined;
	return country ? siteFrom(country) : { label: 'United Kingdom', region: DEFAULT_REGION, matched: true };
}

// Sizing

const BIG_APPLIANCE_W = 300;
const BANK_STEPS = [100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1600];
const SOLAR_STEP_W = 200;
const SOLAR_MAX_W = 2400;
const LARGE_12V_BANK_AH = 600;
const LARGE_INVERTER_W: Record<number, number> = { 12: 3000, 24: 5000 };
const dcdcFor = (bankAh: number): number => (bankAh <= 200 ? 30 : 50);
const CHARGER_C = 0.15;
const CHARGE_FROM_SOC = 20;
const AUTONOMY: Record<BuildType, { offered: number[]; recommended: number }> = {
	van: { offered: [1, 2, 3], recommended: 2 },
	boat: { offered: [1, 2, 3], recommended: 2 },
	'off-grid': { offered: [1, 2, 3], recommended: 2 },
	hybrid: { offered: [0.5, 1, 2], recommended: 1 }
};
const HYBRID_RUNGS = [...INVERTER_RUNGS, 6000, 8000, 10000, 12000];
const shoreChemistry = (chemistry: Chemistry): string => (chemistry === 'lithium' ? 'lifepo4' : 'agm');
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

export function hoursToFull(bankAh: number, chargerA: number, chemistry: Chemistry, voltage: number): number {
	return shoreCharge({ batteryAh: bankAh, chargerAmps: chargerA, startSocPercent: CHARGE_FROM_SOC, chemistry: shoreChemistry(chemistry), batteryVoltage: voltage }).totalHours;
}

function dailyEnergy(appliances: Appliance[], hasInverter: boolean) {
	const counted = appliances.filter((row) => row.circuit === 'dc' || hasInverter);
	const budget = energyBudget(
		counted.map((row) => ({ id: row.id, name: row.label, watts: row.circuit === 'ac' ? row.watts / INVERTER_EFFICIENCY : row.watts, hoursPerDay: row.hoursPerDay, qty: row.qty })),
		{ batteryAh: 100, batteryVoltage: 12 }
	);
	const wh = new Map(budget.perLoad.map((load) => [load.id, load.wh]));
	const onCircuit = (circuit: Circuit): number => sum(counted.filter((row) => row.circuit === circuit).map((row) => wh.get(row.id) ?? 0));
	return { dailyWh: budget.dailyWh, dailyWhDc: onCircuit('dc'), dailyWhAc: onCircuit('ac'), perAppliance: appliances.map((row) => ({ id: row.id, wh: wh.get(row.id) ?? 0 })) };
}

interface DesignInput {
	buildType: BuildType;
	chemistry: Chemistry;
	appliances: Appliance[];
	charging: ChargingAnswers;
	highPowerTogether: boolean;
	choices: Choices;
}

function sizeInverterFor(input: DesignInput, voltage: number) {
	const acRows = input.appliances.filter((row) => row.circuit === 'ac').map((row) => row.watts * row.qty);
	const big = acRows.filter((watts) => watts >= BIG_APPLIANCE_W);
	const small = acRows.filter((watts) => watts < BIG_APPLIANCE_W);
	const peakW = input.highPowerTogether ? sum(acRows) : Math.max(0, ...big) + sum(small);
	const rungs = input.buildType === 'hybrid' ? HYBRID_RUNGS : INVERTER_RUNGS;
	const hybridRung = (watts: number): number => rungs.find((rung) => rung >= inverterWattsNeeded(watts)) ?? (rungs[rungs.length - 1] as number);
	const recommendedW = acRows.length === 0 ? 0 : input.buildType === 'hybrid' ? hybridRung(peakW) : sizeInverter({ continuousWatts: peakW, batteryVoltage: voltage }).recommendedInverter;
	const chosenW = input.choices.inverterW ?? recommendedW;
	const dcCurrentA = chosenW > 0 ? sizeInverter({ continuousWatts: chosenW, batteryVoltage: voltage }).dcCurrent : 0;
	const at = rungs.indexOf(recommendedW);
	const nearby = at < 0 ? rungs.slice(4, 7) : rungs.slice(Math.max(0, at - 1), at + 2);
	const options = [...new Set([...nearby, ...(chosenW > 0 ? [chosenW] : [])])].sort((a, b) => a - b);
	return { peakW, recommendedW, chosenW, dcCurrentA, options };
}

const usableWhPerAh = (voltage: number, chemistry: Chemistry): number => usableCapacity(1, DOD_BY_CHEMISTRY[chemistry], voltage).usableWh;

function bankOption(ah: number, dailyWh: number, voltage: number, chemistry: Chemistry, inverterA: number) {
	const bank = sizeBank({ numBatteries: 1, batteriesInSeries: 1, batteryVoltage: voltage, batteryAh: ah, chemistry: shoreChemistry(chemistry) });
	const { usableWh } = usableCapacity(ah, DOD_BY_CHEMISTRY[chemistry], voltage);
	return { ah, days: dailyWh > 0 ? usableWh / dailyWh : null, maxContinuousA: bank.maxContinuousCurrent, feedsInverter: bank.maxContinuousCurrent >= inverterA };
}

function bankForDays(days: number, dailyWh: number, voltage: number, chemistry: Chemistry): number {
	const needed = (days * dailyWh) / usableWhPerAh(voltage, chemistry);
	return BANK_STEPS.find((step) => step >= needed) ?? (BANK_STEPS[BANK_STEPS.length - 1] as number);
}

function recommendVoltage(input: DesignInput, dailyWh: number, peakW: number): { voltage: number; reason: string | null } {
	const twoDaysAh = (voltage: number): number => (2 * dailyWh) / usableWhPerAh(voltage, input.chemistry);
	const inverterAt = (voltage: number): number => sizeInverter({ continuousWatts: peakW, batteryVoltage: voltage }).recommendedInverter;
	if (input.buildType === 'hybrid') return { voltage: 48, reason: 'Home batteries and the hybrid inverters that take the grid and the roof’s solar are 48 V.' };
	if (input.buildType === 'off-grid' && (inverterAt(24) >= (LARGE_INVERTER_W[24] as number) || twoDaysAh(24) > LARGE_12V_BANK_AH)) {
		return { voltage: 48, reason: 'An off-grid system this size runs cooler cables and smaller fuses at 48 V.' };
	}
	if (peakW > 0 && inverterAt(12) >= (LARGE_INVERTER_W[12] as number)) return { voltage: 24, reason: `A ${inverterAt(12)} W inverter draws over 250 A at 12 V; 24 V halves the current.` };
	if (twoDaysAh(12) > LARGE_12V_BANK_AH) return { voltage: 24, reason: `Two days of use needs over ${LARGE_12V_BANK_AH} Ah at 12 V; 24 V halves the bank's current.` };
	return { voltage: 12, reason: null };
}

function solarOption(watts: number, dailyWh: number, voltage: number, bankAh: number, input: DesignInput) {
	const { hours } = sunHoursOf(input.charging);
	const { effectiveWatts } = solarChargeTime({ totalWatts: watts, systemVoltage: voltage, batteryAh: bankAh, dodPercent: DOD_BY_CHEMISTRY[input.chemistry], sunHours: hours });
	const whPerDay = effectiveWatts * hours;
	return { watts, whPerDay, shareOfDay: dailyWh > 0 ? whPerDay / dailyWh : null };
}

const MAINS_ONLY: Record<string, string> = { shore: 'on hook-up', grid: 'on grid power', generator: 'while the generator runs' };
const MAINS_FROM: Record<BuildType, string> = { van: 'hook-up', boat: 'hook-up', 'off-grid': 'a generator or the grid', hybrid: 'the grid' };

/** Sizes the whole system from the answers. */
export function designFrom(answers: DesignInput) {
	const input = { ...answers, appliances: wired(answers.appliances) };
	const { chemistry, choices } = input;
	const charging = effectiveCharging(input.buildType, input.charging);
	const issues: Issue[] = [];
	const at12 = sizeInverterFor(input, 12);
	const hasInverter = (choices.inverterW ?? at12.recommendedW) > 0;
	const energy = dailyEnergy(input.appliances, hasInverter);
	const recommended = recommendVoltage(input, energy.dailyWh, at12.peakW);
	const voltage = choices.systemVoltage ?? recommended.voltage;
	const inverter = sizeInverterFor(input, voltage);
	const autonomy = AUTONOMY[input.buildType];
	const offered = energy.dailyWh > 0 ? autonomy.offered.map((days) => bankForDays(days, energy.dailyWh, voltage, chemistry)) : [100, 200, 300];
	const steps = [...new Set(offered)];
	const forDays = energy.dailyWh > 0 ? bankForDays(autonomy.recommended, energy.dailyWh, voltage, chemistry) : 200;
	const recommendedAh = BANK_STEPS.find((step) => step >= forDays && bankOption(step, energy.dailyWh, voltage, chemistry, inverter.dcCurrentA).feedsInverter) ?? forDays;
	if (!steps.includes(recommendedAh)) steps.push(recommendedAh);
	const bankAh = choices.bankAh ?? recommendedAh;
	const candidates = [...new Set([...steps, bankAh])].sort((a, b) => a - b).map((ah) => bankOption(ah, energy.dailyWh, voltage, chemistry, inverter.dcCurrentA));
	const chosenBank = candidates.find((candidate) => candidate.ah === bankAh) as (typeof candidates)[number];

	let solar: { candidates: ReturnType<typeof solarOption>[]; recommendedW: number; chosen: ReturnType<typeof solarOption> } | null = null;
	if (charging.solar) {
		const perWatt = solarOption(1, 1, voltage, bankAh, input).whPerDay;
		const forShare = (share: number): number => {
			const rounded = Math.ceil((share * energy.dailyWh) / perWatt / SOLAR_STEP_W) * SOLAR_STEP_W;
			return Math.min(Math.max(rounded, SOLAR_STEP_W), SOLAR_MAX_W);
		};
		const steps = energy.dailyWh > 0 ? [0.5, 1, 1.5].map(forShare) : [200, 400, 600];
		const onlyCharger = !charging.alternator && !hasAcSource(charging);
		const recommendedW = energy.dailyWh > 0 ? forShare(input.buildType === 'off-grid' || onlyCharger ? 1 : 0.5) : 400;
		const chosenW = choices.solarW ?? recommendedW;
		const options = [...new Set([...steps, recommendedW, chosenW])].sort((a, b) => a - b).map((watts) => solarOption(watts, energy.dailyWh, voltage, bankAh, input));
		const chosen = options.find((option) => option.watts === chosenW) as (typeof options)[number];
		solar = { candidates: options, recommendedW, chosen };
		if (onlyCharger && chosen.shareOfDay !== null && chosen.shareOfDay < 0.5) {
			issues.push({ severity: 'warning', message: `The ${chosenW} W array replaces under half a day's use, and it is the only way to charge.` });
		}
	}

	let dcdc: { amps: number; recommendedA: number; alternatorLimitA: number | null } | null = null;
	if (charging.alternator) {
		const recommendedA = dcdcFor(bankAh);
		const amps = choices.dcdcA ?? recommendedA;
		let alternatorLimitA: number | null = null;
		if (charging.alternatorAmps && charging.alternatorAmps > 0) {
			const maxChargeRate = DCDC_CHEMISTRIES.find((candidate) => candidate.id === chemistry)?.maxChargeRate ?? 0.5;
			alternatorLimitA = chargerLimits({ alternatorAmps: charging.alternatorAmps, batteryAh: bankAh, maxChargeRate }).maxFromAlternator;
			if (alternatorLimitA < amps) {
				issues.push({ severity: 'warning', message: `A ${charging.alternatorAmps} A alternator can supply about ${alternatorLimitA} A continuously, less than the ${amps} A DC-DC charger this bank gets.` });
			}
		}
		dcdc = { amps, recommendedA, alternatorLimitA };
	}

	let shore: { chargerA: number; recommendedA: number; hoursToFull: number } | null = null;
	if (hasAcSource(charging)) {
		const recommendedA = Math.max(10, Math.round(bankAh * CHARGER_C));
		const chargerA = choices.chargerA ?? recommendedA;
		shore = { chargerA, recommendedA, hoursToFull: hoursToFull(bankAh, chargerA, chemistry, voltage) };
	}

	const shortestStay = autonomy.offered[0] as number;
	if (chosenBank.days !== null && chosenBank.days < shortestStay) {
		issues.push({ severity: 'warning', message: input.buildType === 'hybrid' ? `A ${bankAh} Ah bank carries your use for under ${shortestStay * 24} hours of an outage.` : `A ${bankAh} Ah bank holds under a day of your use.` });
	}
	if (inverter.chosenW > 0 && !chosenBank.feedsInverter) {
		issues.push({ severity: 'warning', message: `A ${bankAh} Ah ${chemistry === 'lithium' ? 'lithium' : 'AGM'} bank delivers about ${Math.round(chosenBank.maxContinuousA)} A, less than the ${Math.round(inverter.dcCurrentA)} A a ${inverter.chosenW} W inverter draws at full load.` });
	}
	if (input.appliances.some((row) => row.circuit === 'ac') && inverter.chosenW <= 0) {
		const source = firstAcSource(charging);
		issues.push(
			source
				? { severity: 'warning', message: `Without an inverter the mains appliances only work ${MAINS_ONLY[source]}.` }
				: { severity: 'error', message: `Mains appliances need an inverter or ${MAINS_FROM[input.buildType]} to run from.` }
		);
	}
	if (!charging.solar && !charging.alternator && !hasAcSource(charging)) issues.push({ severity: 'warning', message: 'Nothing charges the batteries.' });

	return {
		energy,
		inverter,
		voltage: { recommended: recommended.voltage, chosen: voltage, reason: recommended.reason },
		bank: { candidates, recommendedAh, chosen: chosenBank },
		solar,
		dcdc,
		shore,
		mains: inverter.chosenW > 0 || hasAcSource(charging),
		monitoring: choices.monitoring ?? chemistry === 'lithium',
		issues
	};
}

export type Design = ReturnType<typeof designFrom>;

/** A day of use at a starter level, shown on its tile. */
export function starterDailyWh(buildType: BuildType, level: UsageLevel): number {
	return dailyEnergy(starterAppliances(buildType, level), true).dailyWh;
}

function loadRequest(row: Appliance): NonNullable<SystemSpec['dcLoads']>[number] {
	const watts = row.watts * row.qty;
	return { componentId: row.componentId, label: rowLabel(row), ...(row.catalogueWatts === null || watts !== row.catalogueWatts ? { watts } : {}) };
}

/** What the generator gets from the answers. */
export function specFrom(answers: Answers, design: Design, standard: SystemSpec['standard']): SystemSpec {
	const charging = effectiveCharging(answers.buildType, answers.charging);
	const rows = wired(answers.appliances);
	const source = firstAcSource(charging);
	const { choices } = answers;
	return {
		systemVoltage: design.voltage.chosen as SystemSpec['systemVoltage'],
		chemistry: answers.chemistry,
		capacityAh: design.bank.chosen.ah,
		...(design.inverter.chosenW > 0 ? { inverterW: design.inverter.chosenW } : {}),
		...(design.solar ? { solarW: design.solar.chosen.watts } : {}),
		alternator: charging.alternator,
		shore: source !== null,
		...(source === 'generator' || source === 'grid' ? { acSource: source } : {}),
		brand: answers.brand,
		standard,
		loads: 'none',
		dcLoads: rows.filter((row) => row.circuit === 'dc').map(loadRequest),
		acLoads: design.mains ? rows.filter((row) => row.circuit === 'ac').map(loadRequest) : [],
		...(choices.monitoring !== null ? { monitoring: design.monitoring } : {}),
		...(design.mains ? { acVoltage: answers.acVoltage as 230 | 120 } : {}),
		...(design.dcdc && choices.dcdcA !== null ? { dcdcA: design.dcdc.amps } : {}),
		...(design.shore && choices.chargerA != null ? { chargerA: design.shore.chargerA } : {}),
		...(Object.keys(answers.pins).length > 0 ? { pins: answers.pins } : {}),
		...(answers.buildType === 'hybrid' ? { dcSpare: false } : {}),
		buildType: answers.buildType
	};
}

const SYSTEM_NAMES: Record<BuildType, string> = { van: 'Campervan', boat: 'Boat', 'off-grid': 'Off-grid cabin', hybrid: 'Home backup' };

export const systemName = (answers: Answers, design: Design): string => `${SYSTEM_NAMES[answers.buildType]} ${design.voltage.chosen} V ${answers.chemistry === 'lithium' ? 'lithium' : 'AGM'} system`;

/** Everything a build needs from the answers, with what stops it. */
export function planFrom(answers: Answers, standard: SystemSpec['standard']) {
	const design = designFrom(answers);
	const spec = specFrom(answers, design, standard);
	return {
		design,
		spec,
		key: JSON.stringify(spec),
		name: systemName(answers, design),
		blockers: [...rowIssues(answers.appliances), ...design.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.message)]
	};
}

// Answers

const NO_CHOICES: Choices = { systemVoltage: null, bankAh: null, solarW: null, inverterW: null, dcdcA: null, chargerA: null, monitoring: null };

export function initialAnswers(acVoltage: number, site: Site = defaultSite()): Answers {
	return {
		buildType: 'van',
		brand: 'generic',
		chemistry: 'lithium',
		acVoltage,
		appliances: starterAppliances('van', 'typical'),
		charging: { ...DEFAULT_CHARGING.van, site, seasons: DEFAULT_SEASON, sunHours: null, alternatorAmps: null },
		chargingTouched: false,
		starterLevel: 'typical',
		highPowerTogether: false,
		choices: NO_CHOICES,
		pins: {}
	};
}

export type AnswerAction =
	| { type: 'set'; patch: Partial<Pick<Answers, 'brand' | 'chemistry' | 'acVoltage' | 'highPowerTogether'>> }
	| { type: 'buildType'; buildType: BuildType }
	| { type: 'charging'; patch: Partial<ChargingAnswers> }
	| { type: 'starter'; level: UsageLevel }
	| { type: 'addAppliance'; appliance: Appliance }
	| { type: 'updateAppliance'; id: string; patch: Partial<Appliance> }
	| { type: 'swapAppliance'; id: string; appliance: Appliance }
	| { type: 'removeAppliance'; id: string }
	| { type: 'loadTotals'; totals: LoadTotals }
	| { type: 'listAppliances' }
	| { type: 'clearAppliances' }
	| { type: 'choose'; patch: Partial<Choices> }
	| { type: 'resetChoice'; key: keyof Choices }
	| { type: 'pin'; role: PartRole; part: PinnedPart | null; combo?: boolean }
	| { type: 'clearPins' };

const without = <T extends object>(from: T, key: PropertyKey): T => {
	if (!(key in from)) return from;
	const copy = { ...from };
	delete (copy as Record<PropertyKey, unknown>)[key];
	return copy;
};

/** The part a combo unit stands in for: a DC-DC charger with solar, or an inverter with a charger. */
export const COMBO_PARTNER: Partial<Record<PartRole, PartRole>> = { dcdc: 'mppt', inverter: 'acdc' };

/** Choosing a distributor resets its feed, and a unit that does two jobs replaces the other part. */
export function withPin(pins: Answers['pins'], role: PartRole, part: PinnedPart | null, combo?: boolean): Answers['pins'] {
	const kept = role === 'distributor' ? without(pins, 'feed') : pins;
	if (!part) return without(kept, role);
	const next = { ...kept, [role]: part };
	const partner = combo ? COMBO_PARTNER[role] : undefined;
	return partner ? without(next, partner) : next;
}

const LISTED = { starterLevel: null, loadTotals: null, listBeforeTotals: null };

/** The reducer for the answers. */
export function reduceAnswers(answers: Answers, action: AnswerAction): Answers {
	switch (action.type) {
		case 'set': {
			const { patch } = action;
			const changesParts = (patch.brand !== undefined && patch.brand !== answers.brand) || (patch.chemistry !== undefined && patch.chemistry !== answers.chemistry) || (patch.acVoltage !== undefined && patch.acVoltage !== answers.acVoltage);
			return { ...answers, ...patch, ...(changesParts ? { pins: {} } : {}) };
		}
		case 'buildType':
			return {
				...answers,
				buildType: action.buildType,
				charging: answers.chargingTouched ? answers.charging : { ...answers.charging, ...DEFAULT_CHARGING[action.buildType] },
				appliances: answers.starterLevel ? starterAppliances(action.buildType, answers.starterLevel) : answers.appliances
			};
		case 'charging':
			return {
				...answers,
				charging: { ...answers.charging, ...oneAcSource(action.patch) },
				chargingTouched: answers.chargingTouched || CHARGING_KEYS.some((key) => action.patch[key] !== undefined)
			};
		case 'starter':
			return { ...answers, appliances: starterAppliances(answers.buildType, action.level), starterLevel: action.level, loadTotals: null, listBeforeTotals: null };
		case 'addAppliance':
			return { ...answers, appliances: [...answers.appliances, action.appliance], ...LISTED };
		case 'updateAppliance':
			return { ...answers, appliances: answers.appliances.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row)), ...LISTED };
		case 'swapAppliance':
			return { ...answers, appliances: answers.appliances.map((row) => (row.id === action.id ? { ...action.appliance, id: row.id } : row)), ...LISTED };
		case 'removeAppliance':
			return { ...answers, appliances: answers.appliances.filter((row) => row.id !== action.id), ...LISTED };
		case 'loadTotals':
			return {
				...answers,
				appliances: rowsFromTotals(action.totals),
				starterLevel: null,
				loadTotals: action.totals,
				listBeforeTotals: answers.loadTotals ? (answers.listBeforeTotals ?? null) : { appliances: answers.appliances, starterLevel: answers.starterLevel }
			};
		case 'listAppliances': {
			const before = answers.listBeforeTotals ?? { appliances: starterAppliances(answers.buildType, 'typical'), starterLevel: 'typical' as const };
			return { ...answers, ...before, loadTotals: null, listBeforeTotals: null };
		}
		case 'clearAppliances':
			return { ...answers, appliances: [], ...LISTED };
		case 'choose': {
			const { patch } = action;
			const changesVoltage = patch.systemVoltage !== undefined && patch.systemVoltage !== answers.choices.systemVoltage;
			const changesDcdc = patch.dcdcA !== undefined && patch.dcdcA !== answers.choices.dcdcA;
			const pins = changesVoltage ? {} : changesDcdc ? without(answers.pins, 'dcdc') : answers.pins;
			return { ...answers, choices: { ...answers.choices, ...(changesVoltage ? { bankAh: null } : {}), ...patch }, pins };
		}
		case 'resetChoice':
			return {
				...answers,
				choices: { ...answers.choices, [action.key]: null, ...(action.key === 'systemVoltage' ? { bankAh: null } : {}) },
				...(action.key === 'systemVoltage' ? { pins: {} } : {})
			};
		case 'pin':
			return { ...answers, pins: withPin(answers.pins, action.role, action.part, action.combo) };
		case 'clearPins':
			return { ...answers, pins: {} };
	}
}
