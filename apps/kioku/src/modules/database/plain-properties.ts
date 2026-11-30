import type { TProperty } from './database';
import { readDate } from './format';

/**
 * How a property of a page outside a database shows and edits. With no schema, its YAML value decides: `true` or
 * `false` is a checkbox, a number a number, `YYYY-MM-DD` a date, a web address a link, `[[Page]]` or a list of them
 * page links, another list its items, and anything else text. Values that are none of these, such as a map, only show.
 */
export type TPlainProperty =
	| { kind: 'field'; property: TProperty }
	| { kind: 'links'; items: string[] }
	| { kind: 'list'; items: string[] }
	| { kind: 'other'; text: string };

/**
 * Frontmatter keys a page uses for itself, which aren't its properties: its icon, cover, `created:` from an import,
 * the `order:` of its subpages, and its Full width and Lock page settings, `width:` and `locked:`
 */
export const PAGE_KEYS = new Set(['icon', 'cover', 'created', 'order', 'width', 'locked']);

export function plainProperty(name: string, value: unknown): TPlainProperty {
	const field = (type: TProperty['type']): TPlainProperty => ({
		kind: 'field',
		property: { name, type }
	});
	if (typeof value === 'boolean') {
		return field('checkbox');
	}
	if (typeof value === 'number') {
		return field('number');
	}
	if (readDate(value) != null) {
		return field('date');
	}
	if (typeof value === 'string') {
		if (isLink(value)) {
			return { kind: 'links', items: [value] };
		}
		return field(/^https?:\/\/\S+$/i.test(value.trim()) ? 'url' : 'text');
	}
	if (Array.isArray(value) && value.every((item) => typeof item !== 'object' || item == null)) {
		const items = value.filter((item) => item != null && item !== '').map(String);
		return items.length > 0 && items.every(isLink)
			? { kind: 'links', items }
			: { kind: 'list', items };
	}
	return value == null ? field('text') : { kind: 'other', text: JSON.stringify(value) };
}

/**
 * A list's or links' value from the text it is edited as, items split at commas outside `[[…]]`: one item stays a
 * plain value as it was, more become a list, none removes the property
 */
export function plainListValue(text: string, wasList: boolean): unknown {
	const items = splitItems(text);
	if (!items.length) {
		return null;
	}
	return items.length === 1 && !wasList ? items[0] : items;
}

/** The text a list's or links' items are edited as */
export function plainListText(items: string[]): string {
	return items.join(', ');
}

/** A new property's value from what was typed: a number when it reads as one, else the text */
export function plainValue(text: string): unknown {
	const trimmed = text.trim();
	if (trimmed === '') {
		return null;
	}
	const number = Number(trimmed);
	return /^-?\d+(\.\d+)?$/.test(trimmed) && Number.isFinite(number) ? number : trimmed;
}

function isLink(text: string): boolean {
	return /^\[\[[^\]]+\]\]$/.test(text.trim());
}

function splitItems(text: string): string[] {
	const items: string[] = [];
	let current = '';
	let depth = 0;
	for (const char of text) {
		if (char === '[') {
			depth++;
		} else if (char === ']') {
			depth = Math.max(0, depth - 1);
		}
		if (char === ',' && depth === 0) {
			items.push(current);
			current = '';
		} else {
			current += char;
		}
	}
	items.push(current);
	return items.map((item) => item.trim()).filter((item) => item !== '');
}
