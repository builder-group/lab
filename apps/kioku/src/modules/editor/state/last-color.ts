import { createState } from 'feature-state';
import { isColor, type TColor } from '../chrome/colors';

/*
 * The color picked last on this device, as Notion's "Last used": Color's menus show it first, and ⌘⇧H gives it to the
 * selected text or blocks. Picking Default doesn't change it. It is device state, never written to a file.
 */

const LAST_COLOR_KEY = 'kioku:last-color';

export interface TLastColor {
	key: 'color' | 'background';
	color: Exclude<TColor, 'default'>;
}

export const $lastColor = createState<TLastColor | null>(readLastColor());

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
	try {
		localStorage.setItem(LAST_COLOR_KEY, `${key}:${color}`);
	} catch {
		// Not kept when storage is unavailable
	}
}

function readLastColor(): TLastColor | null {
	try {
		const [key, color] = (localStorage.getItem(LAST_COLOR_KEY) ?? '').split(':');
		if ((key === 'color' || key === 'background') && color != null && isColor(color)) {
			return color !== 'default' ? { key, color } : null;
		}
	} catch {
		// Storage unavailable: nothing remembered
	}
	return null;
}
