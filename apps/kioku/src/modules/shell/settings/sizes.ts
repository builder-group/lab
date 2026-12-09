import { useFeatureState } from 'feature-react/state';
import { createState, type TState } from 'feature-state';
import { deviceSetting, isFiniteNumber } from '@/environment';

/*
 * The two sizes in Kioku settings › Appearance, as macOS's and Abstand's text size settings: Interface size scales the
 * window's chrome, its text, controls, rows and icons (`--ui-scale` in the tokens), and Page text size scales what pages
 * show, their text and the type in databases (`--page-text-scale` in the app's stylesheet). Each goes from 85% to 130%
 * in 5% steps. They set the variables on <html> when this module loads, before the window first paints. Settings of
 * the person's on this device.
 */

export const SIZE_RANGE = { min: 0.85, max: 1.3, step: 0.05 } as const;

const INTERFACE_SIZE = deviceSetting({
	name: 'interfaceSize',
	is: isSize,
	fallback: 1
});

const PAGE_TEXT_SIZE = deviceSetting({
	name: 'pageTextSize',
	is: isSize,
	fallback: 1
});

const $interfaceSize = createState(INTERFACE_SIZE.read());
const $pageTextSize = createState(PAGE_TEXT_SIZE.read());

applyScale('--ui-scale', $interfaceSize.get());
applyScale('--page-text-scale', $pageTextSize.get());
INTERFACE_SIZE.listen((size) => {
	$interfaceSize.set(size);
	applyScale('--ui-scale', size);
});
PAGE_TEXT_SIZE.listen((size) => {
	$pageTextSize.set(size);
	applyScale('--page-text-scale', size);
});

/** The interface size and how to change it, for Settings */
export function useInterfaceSize(): TSize {
	return useSize($interfaceSize, INTERFACE_SIZE.write, '--ui-scale');
}

/** The page text size and how to change it, for Settings */
export function usePageTextSize(): TSize {
	return useSize($pageTextSize, PAGE_TEXT_SIZE.write, '--page-text-scale');
}

function useSize(state: TState<number>, write: (value: number) => void, variable: string): TSize {
	const value = useFeatureState(state);
	return {
		value,
		set: (next) => {
			const size = snap(next);
			state.set(size);
			applyScale(variable, size);
			write(size);
		}
	};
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
