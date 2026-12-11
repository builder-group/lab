import { useFeatureState } from 'feature-react/state';
import { isFiniteNumber, settingState, type TSettingState } from '@/environment';

/*
 * The two sizes in Kioku settings › Appearance, as macOS's and Abstand's text size settings: Interface size scales the
 * window's chrome, its text, controls, rows and icons (`--ui-scale` in the tokens), and Page text size scales what pages
 * show, their text and the type in databases (`--page-text-scale` in the app's stylesheet). Each goes from 85% to 130%
 * in 5% steps. They set the variables on <html> when this module loads, before the window first paints. Settings of
 * the person's on this device.
 */

export const SIZE_RANGE = { min: 0.85, max: 1.3, step: 0.05 } as const;

const INTERFACE_SIZE = sizeSetting('interfaceSize', '--ui-scale');
const PAGE_TEXT_SIZE = sizeSetting('pageTextSize', '--page-text-scale');

/** The interface size and how to change it, for Settings */
export function useInterfaceSize(): TSize {
	return useSize(INTERFACE_SIZE);
}

/** The page text size and how to change it, for Settings */
export function usePageTextSize(): TSize {
	return useSize(PAGE_TEXT_SIZE);
}

function useSize(size: TSettingState<number>): TSize {
	return { value: useFeatureState(size.$value), set: (next) => size.set(snap(next)) };
}

/** A size's setting, which sets `variable` to it */
function sizeSetting(name: string, variable: string): TSettingState<number> {
	const size = settingState({ name, is: isSize, fallback: 1 });
	applyScale(variable, size.$value.get());
	size.$value.listen(({ value }) => applyScale(variable, value));
	return size;
}

function applyScale(variable: string, value: number): void {
	document.documentElement.style.setProperty(variable, String(value));
}

// A step's value as written, 1.1 and not 1.1000000000000001, so a stored size reads back as one of the steps
function snap(value: number): number {
	const { min, max, step } = SIZE_RANGE;
	const steps = Math.round((Math.min(max, Math.max(min, value)) - min) / step);
	return Math.round((min + steps * step) * 100) / 100;
}

function isSize(value: unknown): value is number {
	return isFiniteNumber(value) && value >= SIZE_RANGE.min && value <= SIZE_RANGE.max;
}

export interface TSize {
	value: number;
	set: (value: number) => void;
}
