import type { TPropertyType } from '../../database';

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
		case 'files':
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
 * How many of the first `count` columns stay frozen in a table `room` px wide, by every column's `widths`: as many as
 * leave a column at its narrowest the room to scroll beside them, and all of them where the table fits
 */
export function frozenColumns(widths: readonly number[], count: number, room: number): number {
	const sum = (end: number): number => widths.slice(0, end).reduce((all, width) => all + width, 0);
	let frozen = Math.min(count, widths.length);
	while (frozen > 0 && sum(widths.length) > room && sum(frozen) + COLUMN_MIN > room) {
		frozen--;
	}
	return frozen;
}

/** The header's last cell, which holds Add a property, at its narrowest */
export const END_CELL = 40;

/** Notion's narrowest column; a type narrower than that, such as a checkbox, goes down to its own width */
export const COLUMN_MIN = 100;
