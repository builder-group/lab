import data from './sizing-tables.json';

export interface SocChemistry {
	id: string;
	label: string;
	description: string;
	maxDod: number;
	nominalV: number;
	warnings: string[];
	/** Pairs of state of charge and 12 V resting voltage, full first. */
	curve: [number, number][];
}

export const SOC_CHEMISTRIES = data.chemistries as SocChemistry[];

const round2 = (value: number): number => Math.round(value * 100) / 100;

const findChemistry = (id: string): SocChemistry | null => SOC_CHEMISTRIES.find((row) => row.id === id) ?? null;

/** How many 12 V batteries' worth this system is. */
export function voltageScale(system: number): number {
	return Number.isFinite(system) && system > 0 ? system / 12 : 1;
}

export function voltageToSoc(volts: number, chemistryId: string, system: number): number {
	const chemistry = findChemistry(chemistryId);
	if (!chemistry || !Number.isFinite(volts)) return 0;
	const { curve } = chemistry;
	const reading = volts / voltageScale(system);
	for (let index = 0; index < curve.length - 1; index++) {
		const [upperSoc, upperVolts] = curve[index] as [number, number];
		const [lowerSoc, lowerVolts] = curve[index + 1] as [number, number];
		if (reading <= upperVolts && reading >= lowerVolts) {
			const position = (reading - lowerVolts) / (upperVolts - lowerVolts);
			return Math.round(lowerSoc + position * (upperSoc - lowerSoc));
		}
	}
	return reading >= (curve[0] as [number, number])[1] ? 100 : 0;
}

export function socToVoltage(percent: number, chemistryId: string, system: number): number {
	const chemistry = findChemistry(chemistryId);
	if (!chemistry || !Number.isFinite(percent)) return 0;
	const { curve } = chemistry;
	for (let index = 0; index < curve.length - 1; index++) {
		const [upperSoc, upperVolts] = curve[index] as [number, number];
		const [lowerSoc, lowerVolts] = curve[index + 1] as [number, number];
		if (percent <= upperSoc && percent >= lowerSoc) {
			const position = (percent - lowerSoc) / (upperSoc - lowerSoc);
			return round2(round2(lowerVolts + position * (upperVolts - lowerVolts)) * voltageScale(system));
		}
	}
	const edge = percent >= 100 ? curve[0] : curve[curve.length - 1];
	return round2((edge as [number, number])[1] * voltageScale(system));
}

const SOC_LIMITS = data.socLimits as Record<string, { min: number; max: number; nominal: number }>;

/** What a meter could plausibly read, a little past the curve at both ends. */
export function voltageLimits(chemistryId: string, system: number): { min: number; max: number; nominal: number } | null {
	const limits = SOC_LIMITS[chemistryId];
	if (!limits) return null;
	const scale = voltageScale(system);
	return { min: limits.min * scale, max: limits.max * scale, nominal: limits.nominal * scale };
}

export function fullVoltage(chemistryId: string, system: number): number {
	const chemistry = findChemistry(chemistryId);
	return chemistry ? round2((chemistry.curve[0] as [number, number])[1] * voltageScale(system)) : 0;
}

export function emptyVoltage(chemistryId: string, system: number): number {
	const chemistry = findChemistry(chemistryId);
	return chemistry ? round2((chemistry.curve[chemistry.curve.length - 1] as [number, number])[1] * voltageScale(system)) : 0;
}

export function recommendedMinSoc(chemistryId: string): number {
	const chemistry = findChemistry(chemistryId);
	return chemistry ? 100 - chemistry.maxDod : 0;
}

export function isBelowRecommended(percent: number, chemistryId: string): boolean {
	const chemistry = findChemistry(chemistryId);
	return chemistry ? percent < 100 - chemistry.maxDod : false;
}

export interface SocRow {
	soc: number;
	voltage: number;
	belowRecommendedMin: boolean;
}

export function socRows(chemistryId: string, system: number): SocRow[] {
	const chemistry = findChemistry(chemistryId);
	if (!chemistry) return [];
	return chemistry.curve
		.filter(([percent]) => percent % 10 === 0)
		.map(([percent, volts]) => ({
			soc: percent,
			voltage: round2(volts * voltageScale(system)),
			belowRecommendedMin: percent < 100 - chemistry.maxDod
		}));
}

export type SocStatus = 'Healthy' | 'Good' | 'Below recommended' | 'Low' | 'Critical';

export function socStatus(percent: number, belowRecommended: boolean): SocStatus {
	if (percent >= 80) return 'Healthy';
	if (percent >= 50) return 'Good';
	if (percent >= 20) return belowRecommended ? 'Below recommended' : 'Low';
	return 'Critical';
}

export type SocTone = 'success' | 'primary' | 'destructive';

export function socTone(percent: number): SocTone {
	if (percent >= 80) return 'success';
	return percent >= 20 ? 'primary' : 'destructive';
}

export interface SocLookup {
	/** The measured voltage, held inside what a meter could read. */
	measured: number;
	limits: { min: number; max: number };
	soc: number;
	voltage: number;
	belowRecommended: boolean;
	onCharge: boolean;
	underLoad: boolean;
	full: number;
}

export function lookUpSoc(input: {
	chemistryId: string;
	system: number;
	direction: 'voltage' | 'soc';
	volts: number;
	targetSoc: number;
}): SocLookup {
	const { chemistryId, system, direction, volts, targetSoc } = input;
	const scale = voltageScale(system);
	const limits = voltageLimits(chemistryId, system) ?? { min: 0, max: 0 };
	const measured = Math.min(Math.max(volts, limits.min), limits.max);
	const soc = direction === 'voltage' ? voltageToSoc(measured, chemistryId, system) : targetSoc;
	const full = fullVoltage(chemistryId, system);
	return {
		measured,
		limits,
		soc,
		voltage: direction === 'soc' ? socToVoltage(targetSoc, chemistryId, system) : measured,
		belowRecommended: isBelowRecommended(soc, chemistryId),
		onCharge: direction === 'voltage' && measured > full + 0.05 * scale,
		underLoad: direction === 'voltage' && measured < emptyVoltage(chemistryId, system) - 0.05 * scale,
		full
	};
}

/** The table row nearest the current reading. */
export const isNearSoc = (rowSoc: number, soc: number): boolean => soc >= rowSoc - 5 && soc <= rowSoc + 5;

/** The state of charge a reading starts on when the chemistry changes. */
export const STARTING_SOC = 60;
