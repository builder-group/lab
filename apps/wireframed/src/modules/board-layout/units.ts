import { getDiagramDefaults } from '@/modules/settings';
import type { UnitSystem } from './types';

export const MM_PER_INCH = 25.4;
/** How many screen pixels make a real millimetre at 100 %, on a standard screen. */
export const PX_PER_MM = 96 / MM_PER_INCH;

const NUDGE: Record<UnitSystem, { fine: number; coarse: number }> = {
	metric: { fine: 1, coarse: 10 },
	imperial: { fine: MM_PER_INCH / 16, coarse: MM_PER_INCH }
};

export const nudgeStep = (units: UnitSystem, coarse: boolean): number => (coarse ? NUDGE[units].coarse : NUDGE[units].fine);

const tidy = (value: number, places: number): string => String(Math.round(value * 10 ** places) / 10 ** places);

/** A length as it goes in a number box: no unit, in the unit being worked in. */
export const lengthValue = (mm: number, units: UnitSystem): string => (units === 'imperial' ? tidy(mm / MM_PER_INCH, 3) : tidy(mm, 1));

export const unitLabel = (units: UnitSystem): string => (units === 'imperial' ? 'in' : 'mm');

/** A length to read, with its unit. Inches go to the nearest sixteenth. */
export function formatLength(mm: number, units: UnitSystem): string {
	if (units === 'metric') return `${tidy(mm, 1)} mm`;
	const sixteenths = Math.round((mm / MM_PER_INCH) * 16);
	const whole = Math.trunc(sixteenths / 16);
	const rest = Math.abs(sixteenths % 16);
	if (rest === 0) return `${whole}″`;
	let top = rest;
	let bottom = 16;
	while (top % 2 === 0) {
		top /= 2;
		bottom /= 2;
	}
	return whole === 0 ? `${sixteenths < 0 ? '-' : ''}${top}/${bottom}″` : `${whole} ${top}/${bottom}″`;
}

export const formatSize = (widthMm: number, heightMm: number, units: UnitSystem): string =>
	units === 'imperial' ? `${formatLength(widthMm, units)} × ${formatLength(heightMm, units)}` : `${tidy(widthMm, 1)} × ${tidy(heightMm, 1)} mm`;

/** What someone typed, in millimetres. Null when it isn't a number. */
export function parseLength(text: string, units: UnitSystem): number | null {
	const value = Number(text.trim());
	if (text.trim() === '' || !Number.isFinite(value)) return null;
	return units === 'imperial' ? value * MM_PER_INCH : value;
}

/** What a new sheet works in, from the settings page. */
export const boardUnits = (): UnitSystem => (getDiagramDefaults().unitSystem === 'imperial' ? 'imperial' : 'metric');
