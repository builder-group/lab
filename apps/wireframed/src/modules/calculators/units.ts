import type { StandardId } from '@/modules/electrical';

export type UnitSystem = 'metric' | 'imperial';
export type WireUnit = 'mm2' | 'AWG';

const METRES_PER_FOOT = 0.3048;
const POUNDS_PER_KG = 2.20462;

export const metresToFeet = (metres: number): number => metres / METRES_PER_FOOT;
export const feetToMetres = (feet: number): number => feet * METRES_PER_FOOT;
export const celsiusToFahrenheit = (celsius: number): number => (celsius * 9) / 5 + 32;
export const fahrenheitToCelsius = (fahrenheit: number): number => ((fahrenheit - 32) * 5) / 9;

const WIRE_UNITS: Record<UnitSystem, WireUnit> = { metric: 'mm2', imperial: 'AWG' };
const DEFAULT_STANDARDS: Record<UnitSystem, StandardId> = { metric: 'iec', imperial: 'abyc' };

export const wireUnitFor = (system: UnitSystem): WireUnit => WIRE_UNITS[system];
export const defaultStandardFor = (system: UnitSystem): StandardId => DEFAULT_STANDARDS[system];

/** The range and step of a cable run slider. */
export const RUN_SLIDER: Record<UnitSystem, { unit: string; min: number; max: number; step: number }> = {
	metric: { unit: 'm', min: 0.5, max: 30, step: 0.5 },
	imperial: { unit: 'ft', min: 1, max: 100, step: 1 }
};

/** The range and precision of a typed cable run. */
export const RUN_INPUT: Record<UnitSystem, { min: number; max: number; decimals: number }> = {
	metric: { min: 0.1, max: 100, decimals: 1 },
	imperial: { min: 0.5, max: 330, decimals: 1 }
};

export const metresToDisplay = (metres: number, system: UnitSystem): number =>
	system === 'imperial' ? metresToFeet(metres) : metres;
export const displayToMetres = (value: number, system: UnitSystem): number =>
	system === 'imperial' ? feetToMetres(value) : value;

/** A run in metres, moved to the nearest stop on the slider for this unit system. */
export function snapRunToSlider(metres: number, system: UnitSystem): number {
	const { min, max, step } = RUN_SLIDER[system];
	const snapped = Math.round(metresToDisplay(metres, system) / step) * step;
	return Math.round(displayToMetres(Math.min(max, Math.max(min, snapped)), system) * 1e6) / 1e6;
}

/** A run in metres, clamped and rounded to what can be typed in this unit system. */
export function snapRunToInput(metres: number, system: UnitSystem): number {
	const { min, max, decimals } = RUN_INPUT[system];
	const scale = 10 ** decimals;
	const rounded = Math.round(metresToDisplay(metres, system) * scale) / scale;
	return Math.round(displayToMetres(Math.min(max, Math.max(min, rounded)), system) * 1e6) / 1e6;
}

/**
 * A run in metres, carried over a switch of unit system. A run on a slider stop lands on a stop
 * of the new slider, and one that was typed keeps its value.
 */
export function moveRunToSystem(metres: number, from: UnitSystem, to: UnitSystem): number {
	const { min, max, step } = RUN_SLIDER[from];
	const display = metresToDisplay(metres, from);
	const onStop =
		display >= min - 1e-9 && display <= max + 1e-9 && Math.abs(display / step - Math.round(display / step)) < 1e-6;
	return onStop ? snapRunToSlider(metres, to) : snapRunToInput(metres, to);
}

const fixed = (value: number, decimals: number): string => String(Math.round(value * 10 ** decimals) / 10 ** decimals);

export const formatLength = (metres: number, system: UnitSystem): string =>
	system === 'imperial' ? `${fixed(metresToFeet(metres), 0)} ft` : `${fixed(metres, 1)} m`;
export const formatTemperature = (celsius: number, system: UnitSystem): string =>
	system === 'imperial' ? `${fixed(celsiusToFahrenheit(celsius), 0)} °F` : `${fixed(celsius, 0)} °C`;
/** A cable's temperature rating. Its jacket says °C wherever you are, so that stays first. */
export const formatRating = (celsius: number, system: UnitSystem): string =>
	system === 'imperial' ? `${fixed(celsius, 0)} °C (${fixed(celsiusToFahrenheit(celsius), 0)} °F)` : `${fixed(celsius, 0)} °C`;
export const formatWeight = (kg: number, system: UnitSystem): string =>
	system === 'imperial' ? `${fixed(kg * POUNDS_PER_KG, 0)} lb` : `${fixed(kg, 0)} kg`;

/** Imperial only for a US locale in a US time zone, so a visitor abroad still gets metric. */
export function detectUnitSystem(
	language: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.language,
	timeZone: string | undefined = localTimeZone()
): UnitSystem {
	const region = (language ?? '').split('-')[1]?.toUpperCase();
	const isUsZone = !!timeZone && (timeZone.startsWith('America/') || timeZone === 'Pacific/Honolulu');
	return region === 'US' && isUsZone ? 'imperial' : 'metric';
}

function localTimeZone(): string | undefined {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone;
	} catch {
		return undefined;
	}
}
