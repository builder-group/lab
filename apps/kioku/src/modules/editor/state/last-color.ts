import { createState } from 'feature-state';
import { deviceRecord, isNullOr, isObject } from '@/environment';
import { isColor, type TColor } from '../chrome/colors';

/*
 * The color picked last on this device, as Notion's "Last used": Color's menus show it first, and ⌘⇧H gives it to the
 * selected text or blocks. Picking Default doesn't change it. It is device state, never written to a file.
 */

export interface TLastColor {
	key: 'color' | 'background';
	color: Exclude<TColor, 'default'>;
}

const LAST_COLOR = deviceRecord<TLastColor | null>({
	name: 'last-color',
	version: 1,
	is: isNullOr(isLastColor),
	fallback: null
});

export const $lastColor = createState<TLastColor | null>(LAST_COLOR.read());

/** Remembers a picked color, unless it is Default */
export function rememberColor(key: 'color' | 'background', color: TColor): void {
	if (color === 'default') {
		return;
	}
	const current = $lastColor.get();
	if (current?.key === key && current.color === color) {
		return;
	}
	$lastColor.set({ key, color });
	LAST_COLOR.write({ key, color });
}

function isLastColor(value: unknown): value is TLastColor {
	return (
		isObject(value) &&
		(value['key'] === 'color' || value['key'] === 'background') &&
		typeof value['color'] === 'string' &&
		isColor(value['color']) &&
		value['color'] !== 'default'
	);
}
