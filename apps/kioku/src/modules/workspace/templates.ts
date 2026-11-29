import { baseName, joinPath, parsePageFile, type TPageFile } from './page-file';

export const TEMPLATE_FOLDER = 'Templates';
/** Workspace settings at the root, see docs/workspace-format.md */
export const SETTINGS_FILE = 'kioku.yaml';

/** The stretches of time a repeating template makes a page for */
export type TPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year';

export function isoDate(date: Date): string {
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** ISO 8601 week, for example `2026-W48` */
export function isoWeek(date: Date): string {
	const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
	const weekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
	// The Thursday of this week decides the week's year
	day.setUTCDate(day.getUTCDate() + 4 - weekday);
	const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
	const week = Math.ceil(((day.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
	return `${day.getUTCFullYear()}-W${pad(week)}`;
}

/** Monday to Sunday of the week `date` is in */
export function weekRange(date: Date): TDateRange {
	return periodRange('week', date);
}

/** The first and last day of the day, week (Monday to Sunday), month, quarter or year `date` is in */
export function periodRange(period: TPeriod, date: Date): TDateRange {
	const [y, m, d] = [date.getFullYear(), date.getMonth(), date.getDate()];
	const day = (year: number, month: number, n: number): string => isoDate(new Date(year, month, n));
	switch (period) {
		case 'day':
			return { start: isoDate(date), end: isoDate(date) };
		case 'week': {
			const monday = d - (date.getDay() === 0 ? 7 : date.getDay()) + 1;
			return { start: day(y, m, monday), end: day(y, m, monday + 6) };
		}
		case 'month':
			return { start: day(y, m, 1), end: day(y, m + 1, 0) };
		case 'quarter': {
			const first = m - (m % 3);
			return { start: day(y, first, 1), end: day(y, first + 3, 0) };
		}
		case 'year':
			return { start: day(y, 0, 1), end: day(y, 11, 31) };
	}
}

export interface TDateRange {
	start: string;
	end: string;
}

/**
 * Fills `{{date}}`, `{{date:iso}}`, `{{weekday}}`, `{{week}}`, `{{month}}`, `{{quarter}}`, `{{year}}` and
 * `{{title}}`. Unknown ones stay as written. A template's @Today is the date mention `@{{date:iso}}`, so it
 * becomes the day the page is made for, such as a repeat's day.
 */
export function renderTemplate(template: string, date: Date, title: string): string {
	const values: Record<string, string> = {
		'date': date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
		'date:iso': isoDate(date),
		'weekday': date.toLocaleDateString('en-GB', { weekday: 'long' }),
		'week': isoWeek(date),
		'month': `${date.getFullYear()}-${pad(date.getMonth() + 1)}`,
		'quarter': `${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`,
		'year': String(date.getFullYear()),
		'title': title
	};
	return template.replace(/\{\{\s*([\w:]+)\s*\}\}/g, (match, key: string) => values[key] ?? match);
}

/** A database's templates live in `Templates/<database name>/` */
export function templateFolder(databaseFolder: string): string {
	return joinPath(TEMPLATE_FOLDER, baseName(databaseFolder));
}

/** Files in `Templates/`, which are reached from a database's New menu rather than browsed, like Notion's */
export function isTemplatePath(path: string): boolean {
	return path.startsWith(`${TEMPLATE_FOLDER}/`);
}

export function templatePath(databaseFolder: string, name: string): string {
	return joinPath(templateFolder(databaseFolder), `${name}.md`);
}

/**
 * The database a template page belongs to, by its folder `Templates/<database name>/`, or `null` for a page that
 * isn't a database's template. `databases` are the database folders.
 */
export function templateDatabase(path: string, databases: readonly string[]): string | null {
	const parts = path.split('/');
	if (parts.length !== 3 || parts[0] !== TEMPLATE_FOLDER || !/\.md$/i.test(path)) {
		return null;
	}
	return databases.find((folder) => baseName(folder) === parts[1]) ?? null;
}

/**
 * A new page from a template's text: variables filled in, its frontmatter as preset properties and the rest
 * as the body. Embedded views filtering on `this` stay as written, so they mean the new page. Throws when the
 * template's frontmatter can't be read, rather than starting the page without its properties.
 */
export function instantiateTemplate(
	text: string,
	date: Date,
	title: string
): { properties: Record<string, unknown>; body: string } {
	const file = parsePageFile(renderTemplate(text, date, title));
	if (!file.isUnreadable) {
		return { properties: file.properties, body: file.body };
	}
	// A title such as `Plan: Q4` can break the YAML it fills in, so fill in the values after reading it
	const raw = parsePageFile(text);
	if (raw.isUnreadable) {
		throw new Error(
			`The template's frontmatter can't be read. Fix the YAML at the top of it first.`
		);
	}
	const fill = (value: unknown): unknown =>
		typeof value === 'string'
			? renderTemplate(value, date, title)
			: Array.isArray(value)
				? value.map(fill)
				: value;
	const properties = Object.fromEntries(
		Object.entries(raw.properties).map(([key, value]) => [key, fill(value)])
	);
	return { properties, body: renderTemplate(raw.body, date, title) };
}

/**
 * An existing page started from a template, as Notion does when one is picked on an empty page: the template's
 * body, and its properties to set where the page has no value yet
 */
export function templateStart(
	file: TPageFile,
	text: string,
	date: Date,
	title: string
): { body: string; set: Record<string, unknown> } {
	const page = instantiateTemplate(text, date, title);
	const set = Object.fromEntries(
		Object.entries(page.properties).filter(([key]) => {
			const own = file.properties[key];
			return own == null || own === '';
		})
	);
	return { body: page.body, set };
}

function pad(n: number): string {
	return String(n).padStart(2, '0');
}
