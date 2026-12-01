import { addDays, isoDay } from '@/components';
import type { DateFormat } from '@/environment';
import { isDateType, type TProperty } from './database';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

/** A stored date or range, `null` when the value isn't one */
export interface TDateValue {
	start: string;
	end: string | null;
}

/** Reads `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM` or `{ start, end }` */
export function readDate(value: unknown): TDateValue | null {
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
export function writeDate(date: TDateValue | null): unknown {
	if (date == null) {
		return null;
	}
	return date.end == null || date.end === date.start
		? date.start
		: { start: date.start, end: date.end };
}

/**
 * A day in a property's Date format, with its time after it: "12 Oct 2026 14:30" by default, "12 October 2026"
 * full, "12/10/2026" short, "2026-10-12" ISO, and Today, Tomorrow or Yesterday relative on those days. Without the
 * year when `withYear` is false, which only the default leaves out.
 */
export function formatDay(
	text: string,
	withYear = true,
	format: DateFormat | null = null,
	today: string = isoDay(new Date())
): string {
	const match = DATE.exec(text);
	if (match == null) {
		return text;
	}
	const [, year = '', month = '', day = '', hours, minutes] = match;
	const time = hours != null ? ` ${hours}:${minutes}` : '';
	const index = Number(month) - 1;
	const near =
		format === 'relative'
			? NEAR_DAYS.find((d) => addDays(today, d.offset) === text.slice(0, 10))
			: null;
	switch (format) {
		case 'full':
			return `${Number(day)} ${FULL_MONTHS[index] ?? month} ${year}${time}`;
		case 'short':
			return `${day}/${month}/${year}${time}`;
		case 'iso':
			return `${year}-${month}-${day}${time}`;
		default:
			if (near != null) {
				return `${near.label}${time}`;
			}
			return `${Number(day)} ${MONTHS[index] ?? month}${withYear ? ` ${year}` : ''}${time}`;
	}
}

/**
 * A day or a range in words, like Notion: "1 Jul → 30 Sep 2026", "28 Dec 2026 → 3 Jan 2027", in the property's Date
 * format
 */
export function formatDate(date: TDateValue, format: DateFormat | null = null): string {
	if (date.end == null) {
		return formatDay(date.start, true, format);
	}
	const sameYear = date.start.slice(0, 4) === date.end.slice(0, 4);
	return `${formatDay(date.start, !sameYear, format)} → ${formatDay(date.end, true, format)}`;
}

/** Notion's Date format choices, as `format:` names them on a date property; `default` writes none */
export const DATE_FORMATS: readonly { value: DateFormat | 'default'; label: string }[] = [
	{ value: 'default', label: 'Default' },
	{ value: 'full', label: 'Full date' },
	{ value: 'short', label: 'Day/Month/Year' },
	{ value: 'iso', label: 'Year-Month-Day' },
	{ value: 'relative', label: 'Relative' }
];

const NEAR_DAYS = [
	{ offset: -1, label: 'Yesterday' },
	{ offset: 0, label: 'Today' },
	{ offset: 1, label: 'Tomorrow' }
];

/** A number in the property's format; rollup averages would otherwise show every digit */
export function formatNumber(
	value: number,
	property?: Pick<TProperty, 'format' | 'currency'>
): string {
	if (property?.format === 'percent') {
		return `${Math.round(value * 1000) / 10}%`;
	}
	if (property?.format === 'currency') {
		try {
			return new Intl.NumberFormat('en-US', {
				style: 'currency',
				currency: property.currency ?? 'USD'
			}).format(value);
		} catch {
			// An unknown currency code in database.yaml
			return `${property.currency ?? ''} ${Math.round(value * 100) / 100}`.trim();
		}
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
		return formatDate(date, property?.dateFormat ?? null);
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
