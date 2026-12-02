import { PAGE_OWN_KEYS, PLAIN_TYPES } from '@/environment';
import type { TProperty, TPropertyType } from '../database';
import { readDate } from './format';

/*
 * Properties of pages outside a database. Their values are the page's frontmatter. Their types are the workspace's,
 * one per name in `properties:` of kioku.yaml, as Obsidian keeps one type per name for a vault, so every page's "Due"
 * is a date and a select's options are the same on every page. A name without a type there is typed by its value.
 * Rust writes the types, see `WorkspaceSettings.setPropertyType`. See docs/decisions/plain-page-properties.md.
 */

/** How a property of a page outside a database shows and edits */
export type TPlainProperty =
	| { kind: 'field'; property: TProperty }
	| { kind: 'links'; items: string[] }
	| { kind: 'list'; items: string[] }
	| { kind: 'other'; text: string };

/** The workspace's property types by name, `properties:` of kioku.yaml as Rust reads them (`plain_property_types`) */
export type TPlainTypes = ReadonlyMap<string, TProperty>;

// The frontmatter keys a page uses for itself, such as `title:` and `icon:`, which aren't its properties
const OWN_KEYS: ReadonlySet<string> = new Set(PAGE_OWN_KEYS);

/** Whether `name` is one of the page's own frontmatter keys, which Rust lists, rather than a property */
export function isOwnKey(name: string): boolean {
	return OWN_KEYS.has(name);
}

/** The types a page outside a database offers, those that need no database, in Notion's order, as Rust lists them */
export { PLAIN_TYPES };

/** The names of a page's properties, in its frontmatter's order */
export function plainNames(values: Record<string, unknown>): string[] {
	return Object.keys(values).filter((name) => !isOwnKey(name));
}

/**
 * How a property shows and edits: as its workspace type says, else by its YAML value: `true` or `false` is a
 * checkbox, a number a number, `YYYY-MM-DD` a date, a web address a link, `[[Page]]` or a list of them page links,
 * another list its items, and anything else text. Values that are none of these, such as a map, only show.
 */
export function plainProperty(name: string, value: unknown, types: TPlainTypes): TPlainProperty {
	const typed = types.get(name);
	if (typed != null) {
		return { kind: 'field', property: typed };
	}
	const field = (type: TPropertyType): TPlainProperty => ({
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

// MARK: - Values

/**
 * A list's or links' value from the text it is edited as, items split at commas outside `[[…]]`: one item stays a
 * plain value as it was, more become a list, none leaves the property empty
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
