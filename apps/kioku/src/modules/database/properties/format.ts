import type { DateFormat } from '@/environment';
import { currency, dateText, percent, type TDateRange } from '@/lib';
import { isDateType, type TProperty } from '../database';

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

/** Reads `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM` or `{ start, end }`, `null` when the value isn't a date */
export function readDate(value: unknown): TDateRange | null {
	if (typeof value === 'string' && DATE.test(value)) {
		return { start: value, end: null };
	}
	const object = asObject<{ start?: unknown; end?: unknown }>(value);
	if (typeof object?.start === 'string' && DATE.test(object.start)) {
		return {
			start: object.start,
			end: typeof object.end === 'string' && DATE.test(object.end) ? object.end : null
		};
	}
	return null;
}

/** The stored form of a date or range: a string for one day, `{ start, end }` for a range */
export function writeDate(date: TDateRange | null): unknown {
	if (date == null) {
		return null;
	}
	return date.end == null || date.end === date.start
		? date.start
		: { start: date.start, end: date.end };
}

/** Notion's Date format choices, as `format:` names them on a date property; `default` writes none */
export const DATE_FORMATS: readonly { value: DateFormat | 'default'; label: string }[] = [
	{ value: 'default', label: 'Default' },
	{ value: 'full', label: 'Full date' },
	{ value: 'short', label: 'Day/Month/Year' },
	{ value: 'iso', label: 'Year-Month-Day' },
	{ value: 'relative', label: 'Relative' }
];

/** A number in the property's format; rollup averages would otherwise show every digit */
export function formatNumber(
	value: number,
	property?: Pick<TProperty, 'format' | 'currency'>
): string {
	if (property?.format === 'percent') {
		return percent(value, 1);
	}
	if (property?.format === 'currency') {
		return currency(value, property.currency ?? 'USD');
	}
	return String(Math.round(value * 100) / 100);
}

/**
 * Text for a property value: related rows by title, dates in words, numbers in the property's format, and a
 * computed value that failed as its error
 */
export function formatValue(value: unknown, property?: TProperty): string {
	if (value == null) {
		return '';
	}
	if (Array.isArray(value)) {
		return value
			.map((item) => formatValue(item, property))
			.filter((text) => text !== '')
			.join(', ');
	}
	if (typeof value === 'number') {
		return formatNumber(value, property);
	}
	if (typeof value === 'boolean') {
		return value ? 'Yes' : 'No';
	}
	const error = readError(value);
	if (error != null) {
		return `Error: ${error}`;
	}
	const object = asObject<{ title?: unknown }>(value);
	if (typeof object?.title === 'string') {
		return object.title;
	}
	const date = readDate(value);
	if (date != null && (property == null || isDateType(property.type) || object != null)) {
		return dateText(date, property?.dateFormat ?? null);
	}
	if (object != null) {
		return JSON.stringify(value);
	}
	return String(value);
}

/** The message of a computed value that failed, which the index sends as `{ error }` */
export function readError(value: unknown): string | null {
	const object = asObject<{ error?: unknown }>(value);
	return typeof object?.error === 'string' ? object.error : null;
}

/** A related row as the index sends it; `path` is `null` for a link that names no row */
export interface TLinkedRow {
	path: string | null;
	title: string;
}

export function readLinks(value: unknown): TLinkedRow[] {
	const items: unknown[] = Array.isArray(value) ? value : value == null ? [] : [value];
	return items.flatMap((item): TLinkedRow[] => {
		const object = asObject<{ path?: unknown; title?: unknown }>(item);
		if (typeof object?.title === 'string') {
			return [{ path: typeof object.path === 'string' ? object.path : null, title: object.title }];
		}
		// A page's own frontmatter holds wikilinks, before the index reads them
		if (typeof item === 'string' && item.trim() !== '') {
			return [{ path: null, title: linkTitle(item) }];
		}
		return [];
	});
}

/**
 * Links read from a page's frontmatter, before the index has read the page, with those naming a page of `folder`, the
 * related database, by its file's name found by `exists`. So a page just made, such as today's from its repeat, shows
 * its relations as the pages they are rather than as the links' text.
 */
export function linksInFolder(
	value: unknown,
	folder: string | null,
	exists: (path: string) => boolean
): TLinkedRow[] {
	return readLinks(value).map((link) => {
		if (link.path != null || folder == null) {
			return link;
		}
		const path = `${folder}/${link.title}.md`;
		return exists(path) ? { path, title: link.title } : link;
	});
}

/** `[[Pillars/Health#Goals|label]]` names the page `Health` */
export function linkTitle(link: string): string {
	const inner = /^\[\[([^\]]*)\]\]$/.exec(link.trim())?.[1] ?? link.trim();
	const target = inner.split('|')[0]?.split('#')[0] ?? inner;
	return target.split('/').pop()?.trim() ?? target;
}

/** A list of strings; a single string counts as a list of one */
export function readList(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.filter((v) => v != null && v !== '').map(String);
	}
	return value == null || value === '' ? [] : [String(value)];
}

function asObject<T extends object>(value: unknown): T | null {
	return value != null && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null;
}

/** A link's site without `www.`, such as `github.com`, or the text itself when it isn't a web address */
export function urlHost(text: string): string {
	try {
		const url = new URL(text);
		return url.host === '' ? text : url.host.replace(/^www\./, '');
	} catch {
		return text;
	}
}
