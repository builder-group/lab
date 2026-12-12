import type { DateFormat } from '@/environment';
import { currency, dateText, percent, type TDateRange } from '@/lib';
import { isDateType, type TProperty, type TPropertyType } from '../database';

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

/**
 * Whether a rollup by `fn` of a property of type `shown` gives a number, which a number format can show: counts,
 * sums, averages and checked shares do, min and max unless of dates, and Show original only of numbers
 */
export function isNumberRollup(fn: string | null, shown: TPropertyType | null): boolean {
	switch (fn) {
		case null:
			return false;
		case 'show':
			return shown === 'number';
		case 'min':
		case 'max':
			return shown == null || !isDateType(shown);
		default:
			return true;
	}
}

/**
 * Reads a date as a row stores it, `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM` or a range `start/end` of either, or as the picker
 * hands it over, `{ start, end }`, which a row shows until Rust reads it back; `null` when the value isn't a date
 */
export function readDate(value: unknown): TDateRange | null {
	if (typeof value === 'string' && DATE.test(value)) {
		const [start = value, end, ...more] = value.split('/');
		if (end == null) {
			return { start, end: null };
		}
		return DATE.test(end) && more.length === 0 ? { start, end } : null;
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

/** Notion's Date format choices, as `format:` names them on a date property; `default` writes none */
export const DATE_FORMATS: readonly { value: DateFormat | 'default'; label: string }[] = [
	{ value: 'default', label: 'Default' },
	{ value: 'full', label: 'Full date' },
	{ value: 'short', label: 'Month/Day/Year' },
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

/** A related row as the index sends it; `path` is `null` while a link the index hasn't read yet is resolved */
export interface TLinkedRow {
	path: string | null;
	title: string;
}

/** The related rows of a relation's value as the index sends it, see `useFrontmatterLinks` before the index reads it */
export function readLinks(value: unknown): TLinkedRow[] {
	const items: unknown[] = Array.isArray(value) ? value : value == null ? [] : [value];
	return items.flatMap((item): TLinkedRow[] => {
		const object = asObject<{ path?: unknown; title?: unknown }>(item);
		return typeof object?.title === 'string'
			? [{ path: typeof object.path === 'string' ? object.path : null, title: object.title }]
			: [];
	});
}

/** A list of strings; a single string counts as a list of one */
export function readList(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.filter((v) => v != null && v !== '').map(String);
	}
	return value == null || value === '' ? [] : [String(value)];
}

/**
 * Whether a value shows rather than "Empty" in a page's properties, or at all on a card, as Notion's do: a checkbox
 * always has one, ticked or not, and a value worked out to 0 or false is one too
 */
export function hasValue(property: TProperty, value: unknown): boolean {
	return property.type === 'checkbox' || readList(value).length > 0;
}

function asObject<T extends object>(value: unknown): T | null {
	return value != null && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null;
}

/** A web address without its `https://` or the `/` a bare site ends in, as a browser's address bar shows it */
export function urlAddress(text: string): string {
	return text.replace(/^https?:\/\/(?=.)/i, '').replace(/^([^/]+)\/$/, '$1');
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
