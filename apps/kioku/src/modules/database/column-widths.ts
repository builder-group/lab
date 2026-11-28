import type { TPropertyType } from './database';

/**
 * A column's width in px by its property's type, so values read without wasting the row: checkboxes and numbers
 * narrow, options and dates medium, text and related pages wider. URLs show their host, so they stay medium.
 */
export function columnWidth(type: TPropertyType): number {
	switch (type) {
		case 'checkbox':
			return 72;
		case 'number':
			return 88;
		case 'select':
		case 'status':
		case 'phone':
		case 'formula':
			return 140;
		case 'date':
		case 'created':
		case 'edited':
		case 'url':
		case 'rollup':
		case 'multi_select':
			return 160;
		case 'email':
			return 180;
		case 'text':
		case 'relation':
			return 220;
	}
}

/** The title column fits its longest title, `measure` giving a title's width in px, between 160 and 320 */
export function nameWidth(titles: readonly string[], measure: (text: string) => number): number {
	const longest = titles.reduce((max, title) => Math.max(max, measure(title)), 0);
	// The cell's padding and its fade at the right edge
	return Math.round(Math.min(NAME_MAX, Math.max(NAME_MIN, longest + 32)));
}

const NAME_MIN = 160;
const NAME_MAX = 320;

/**
 * How many of the columns after the title fit in `available` px, leaving room for the header's last cell, or
 * for the "+N more" chip when some don't fit
 */
export function fittingColumns(
	title: number,
	widths: readonly number[],
	available: number
): number {
	const total = widths.reduce((sum, width) => sum + width, title);
	if (total + END_CELL <= available) {
		return widths.length;
	}
	let used = title + MORE_CHIP;
	let count = 0;
	for (const width of widths) {
		if (used + width > available) {
			break;
		}
		used += width;
		count++;
	}
	return count;
}

/** The header's last cell, which holds Add a property, at its narrowest */
export const END_CELL = 40;
// The "+N more" chip of an embedded view
const MORE_CHIP = 96;
