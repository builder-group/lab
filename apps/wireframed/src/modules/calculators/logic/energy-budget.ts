import { atLeastZero, positiveOr, toNumber } from './number';
import tables from './planning-tables.json';

const { dodByChemistry, defaultDod, solarFactor: SOLAR_FACTOR, inverterEfficiency: INVERTER_EFFICIENCY } = tables.energy;

export { defaultDod as DEFAULT_DOD, INVERTER_EFFICIENCY, SOLAR_FACTOR };
export const DOD_BY_CHEMISTRY: Record<string, number> = dodByChemistry;
export const MAX_CUSTOM_HOURS = tables.energy.maxCustomHours;

export interface PresetLoad {
	id: string;
	label: string;
	defaultHours: number;
	maxHours: number;
	watts: number;
	description: string;
}

export interface QuickAddDevice {
	id: string;
	label: string;
	watts: number;
	defaultHours: number;
	category: string;
	ac?: boolean;
}

export const DEFAULT_LOADS: PresetLoad[] = tables.energy.defaultLoads;
export const QUICK_ADD_DEVICES: QuickAddDevice[] = tables.energy.quickAdd;

const CHARGING_VOLTAGES: [number, number][] = [
	[12, 14.4],
	[24, 28.8],
	[48, 57.6]
];

export function chargingVoltageFor(systemVoltage: number): number {
	return CHARGING_VOLTAGES.find(([voltage]) => voltage === systemVoltage)?.[1] ?? 14.4;
}

export interface EnergyLoad {
	id?: string;
	name?: string;
	watts: unknown;
	hoursPerDay: unknown;
	qty?: unknown;
	ac?: boolean | undefined;
}

export interface EnergyBattery {
	batteryAh?: unknown;
	batteryVoltage?: unknown;
	maxDodPercent?: unknown;
	chemistry?: string;
}

export function loadWattHours(load: EnergyLoad): number {
	const watts = atLeastZero(load.watts);
	const hours = atLeastZero(load.hoursPerDay);
	const quantity = Math.max(0, toNumber(load.qty ?? 1, 0));
	return (watts * hours * quantity) / (load.ac ? INVERTER_EFFICIENCY : 1);
}

export function groupDevices<T extends { category: string }>(devices: T[]): Record<string, T[]> {
	const groups: Record<string, T[]> = {};
	for (const device of devices) (groups[device.category] ??= []).push(device);
	return groups;
}

function dodOf(battery: EnergyBattery): number {
	if (battery.maxDodPercent !== undefined && Number.isFinite(toNumber(battery.maxDodPercent, Number.NaN))) {
		return toNumber(battery.maxDodPercent, defaultDod);
	}
	return battery.chemistry && battery.chemistry in DOD_BY_CHEMISTRY ? (DOD_BY_CHEMISTRY[battery.chemistry] as number) : defaultDod;
}

export function chemistryForDod(dod: number | undefined): 'lithium' | 'agm' {
	return dod !== undefined && dod <= 55 ? 'agm' : 'lithium';
}

export function usableCapacity(batteryAh: unknown, dodPercent: unknown, voltage: unknown): { usableAh: number; usableWh: number } {
	const usableAh = (positiveOr(batteryAh, 100) * atLeastZero(dodPercent, defaultDod)) / 100;
	return { usableAh, usableWh: usableAh * positiveOr(voltage, 12) };
}

export function energyBudget(loads: EnergyLoad[] | undefined, battery: EnergyBattery = {}) {
	const batteryVoltage = positiveOr(battery.batteryVoltage, 12);
	const batteryAh = positiveOr(battery.batteryAh, 100);
	const maxDodPercent = dodOf(battery);
	const { usableAh, usableWh } = usableCapacity(batteryAh, maxDodPercent, batteryVoltage);
	const perLoad = (loads ?? []).map((load) => {
		const wh = loadWattHours(load);
		return { ...load, wh, ah: wh / batteryVoltage };
	});
	const dailyWh = perLoad.reduce((sum, load) => sum + load.wh, 0);
	const dailyAh = dailyWh / batteryVoltage;
	return {
		batteryAh,
		batteryVoltage,
		maxDodPercent,
		usableAh,
		usableWh,
		dailyWh,
		dailyAh,
		daysOfAutonomy: dailyWh > 0 ? usableWh / dailyWh : Number.POSITIVE_INFINITY,
		batteryPercentPerDay: dailyAh > 0 ? Math.min((dailyAh / batteryAh) * 100, 100) : 0,
		perLoad
	};
}

/** The current a solar array puts into the bank, at 75% of its rating unless told otherwise. */
export function solarChargeAmps(watts: unknown, voltage: unknown, factor: unknown = SOLAR_FACTOR): number {
	return (atLeastZero(watts) * toNumber(factor, SOLAR_FACTOR)) / chargingVoltageFor(positiveOr(voltage, 12));
}

export function hoursToReplace(dailyAh: unknown, amps: unknown): number {
	const ah = toNumber(dailyAh);
	const current = toNumber(amps);
	return ah <= 0 || current <= 0 ? 0 : ah / current;
}

export function percentOfMax(value: unknown, max: unknown): number {
	const limit = toNumber(max);
	return limit <= 0 ? 0 : Math.min((toNumber(value) / limit) * 100, 100);
}
