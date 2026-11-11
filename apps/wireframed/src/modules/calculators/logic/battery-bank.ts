import { positiveOr, toNumber } from './number';
import { factorPairs } from './series-parallel';
import tables from './planning-tables.json';

export interface BankChemistry {
	id: string;
	label: string;
	dod: number;
	maxChargeCurrent: number;
	maxDischargeCurrent: number;
	dischargeIsLimit: boolean;
	chargeVoltsPer12: number;
	cycleLife: string;
	weight: number;
	notes: string;
}

export const BANK_CHEMISTRIES: BankChemistry[] = tables.bank.chemistries;
export const BATTERY_AH_PRESETS = tables.bank.batteryAhPresets;
export const BANK_AH_PRESETS = tables.bank.bankAhPresets;
/** A diagonal chain only balances up to this many strings. */
export const MAX_CHAINED_STRINGS = 3;

const POUNDS_PER_KG = 2.20462;
const FIRST_CHEMISTRY = BANK_CHEMISTRIES[0] as BankChemistry;

function wholeCount(value: unknown, fallback: number): number {
	const parsed = Math.floor(toNumber(value, Number.NaN));
	return parsed >= 1 ? parsed : fallback;
}

function chemistryOf(value: unknown): BankChemistry {
	if (value && typeof value === 'object') return value as BankChemistry;
	return BANK_CHEMISTRIES.find((chemistry) => chemistry.id === value) ?? FIRST_CHEMISTRY;
}

export interface BankShape {
	numBatteries: number;
	batteriesInSeries: number;
	numStrings: number;
	totalVoltage: number;
	totalAh: number;
	maxContinuousCurrent: number;
	chemistry: BankChemistry;
}

export type BankWarning =
	| { code: 'parallelBalance' }
	| { code: 'chargesAbove60'; totalVoltage: number; chargingVoltage: number }
	| { code: 'highVoltage'; totalVoltage: number }
	| { code: 'highCurrent'; current: number }
	| { code: 'lifepo4Series'; batteriesInSeries: number; totalVoltage: number }
	| { code: 'manyStrings'; numStrings: number }
	| { code: 'heavyLeadAcid' };

export function bankWarnings(bank: BankShape): BankWarning[] {
	const { numBatteries, batteriesInSeries, numStrings, totalVoltage, totalAh, maxContinuousCurrent, chemistry } = bank;
	const warnings: BankWarning[] = [];
	if (batteriesInSeries === 1 && numBatteries > 4) warnings.push({ code: 'parallelBalance' });
	const chargingVoltage = (totalVoltage / 12) * chemistry.chargeVoltsPer12;
	if (chargingVoltage > 60) warnings.push({ code: 'chargesAbove60', totalVoltage, chargingVoltage: Math.round(chargingVoltage) });
	else if (totalVoltage >= 48) warnings.push({ code: 'highVoltage', totalVoltage });
	if (maxContinuousCurrent > 300) warnings.push({ code: 'highCurrent', current: maxContinuousCurrent });
	if (chemistry.id === 'lifepo4' && batteriesInSeries > 1 && totalVoltage > 48) {
		warnings.push({ code: 'lifepo4Series', batteriesInSeries, totalVoltage });
	}
	if (batteriesInSeries > 1 && numStrings > 4) warnings.push({ code: 'manyStrings', numStrings });
	if (chemistry.id !== FIRST_CHEMISTRY.id && totalVoltage * totalAh > 3600) warnings.push({ code: 'heavyLeadAcid' });
	return warnings;
}

export function bankWarningMessage(warning: BankWarning): string {
	switch (warning.code) {
		case 'parallelBalance':
			return 'Banks of 5+ batteries in parallel are difficult to keep balanced. Use the bus bar / common attachment point wiring method and consider shorter, matched cables.';
		case 'chargesAbove60':
			return `${warning.totalVoltage}V nominal charges to about ${warning.chargingVoltage}V — above 60V DC, where a bank stops being safe to touch. Shroud every terminal and have it installed by someone qualified for it.`;
		case 'highVoltage':
			return `${warning.totalVoltage}V — more shock risk and arc energy than 12V or 24V. Check every component (inverter, charge controller, DC-DC charger) is rated for it.`;
		case 'highCurrent':
			return `Very high max current (${warning.current.toFixed(0)}A). Ensure bus bars, fuses, and isolators are rated accordingly. Consider a higher system voltage to reduce current.`;
		case 'lifepo4Series':
			return `${warning.batteriesInSeries} LiFePO4 batteries in series make ${warning.totalVoltage}V — most makers allow a series string up to 48V at most. Check yours, or use higher-voltage batteries.`;
		case 'manyStrings':
			return `${warning.numStrings} parallel strings — balancing becomes increasingly difficult. Ensure all inter-string cables are identical length and gauge.`;
		case 'heavyLeadAcid':
			return 'Large lead-acid banks are very heavy and have a limited cycle life. Above about 3.6 kWh, LiFePO4 often costs less over its life.';
	}
}

export interface BankInput {
	numBatteries: unknown;
	batteriesInSeries?: unknown;
	batteryVoltage: unknown;
	batteryAh: unknown;
	chemistry: unknown;
}

export function sizeBank(input: BankInput) {
	const chemistry = chemistryOf(input.chemistry);
	const numBatteries = wholeCount(input.numBatteries, 1);
	const batteriesInSeries = Math.min(wholeCount(input.batteriesInSeries, 1), numBatteries);
	const batteryVoltage = positiveOr(input.batteryVoltage, 12);
	const batteryAh = positiveOr(input.batteryAh, 100);
	const numStrings = Math.ceil(numBatteries / batteriesInSeries);
	const totalVoltage = batteryVoltage * batteriesInSeries;
	const totalAh = batteryAh * numStrings;
	const totalWh = totalVoltage * totalAh;
	const stringCurrent = batteryAh * chemistry.maxDischargeCurrent;
	const maxContinuousCurrent = stringCurrent * numStrings;
	const totalWeight = numBatteries * chemistry.weight * (batteryAh / 100) * (batteryVoltage / 12);
	return {
		numBatteries,
		batteriesInSeries,
		numStrings,
		chemistry,
		totalVoltage,
		totalAh,
		totalWh,
		usableWh: totalWh * (chemistry.dod / 100),
		usableAh: totalAh * (chemistry.dod / 100),
		maxContinuousCurrent,
		maxChargeCurrent: batteryAh * chemistry.maxChargeCurrent * numStrings,
		maxPowerW: totalVoltage * maxContinuousCurrent,
		totalWeight,
		totalWeightLb: totalWeight * POUNDS_PER_KG,
		interBatteryCurrentAmps: batteriesInSeries === 1 ? maxContinuousCurrent : stringCurrent,
		warnings: bankWarnings({ numBatteries, batteriesInSeries, numStrings, totalVoltage, totalAh, maxContinuousCurrent, chemistry }).map(bankWarningMessage)
	};
}

export function compareBankConfigs(input: BankInput) {
	const chemistry = chemistryOf(input.chemistry);
	const numBatteries = wholeCount(input.numBatteries, 1);
	const batteryVoltage = positiveOr(input.batteryVoltage, 12);
	const batteryAh = positiveOr(input.batteryAh, 100);
	return factorPairs(numBatteries).map((config) => {
		const voltage = batteryVoltage * config.series;
		const ah = batteryAh * config.parallel;
		const bestFor =
			config.series === 1
				? voltage === 12
					? 'Standard 12V campervan'
					: `${voltage}V with the most capacity`
				: config.parallel === 1
					? `${voltage}V high-power systems`
					: `${voltage}V with increased capacity`;
		return {
			...config,
			voltage,
			ah,
			kWh: (voltage * ah) / 1000,
			maxCurrentA: batteryAh * chemistry.maxDischargeCurrent * config.parallel,
			bestFor
		};
	});
}
