import yaml from 'js-yaml';
import { baseName, joinPath, parsePageFile } from './page-file';

export const TEMPLATE_FOLDER = 'Templates';
export const JOURNAL_FOLDER = 'Journal';
export const REVIEW_FOLDER = 'Reviews';
/** Workspace settings at the root, see docs/workspace-format.md */
export const SETTINGS_FILE = 'kioku.yaml';

export function isoDate(date: Date): string {
	const pad = (n: number): string => String(n).padStart(2, '0');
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
	return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Monday to Sunday of the week `date` is in */
export function weekRange(date: Date): { start: string; end: string } {
	const weekday = date.getDay() === 0 ? 7 : date.getDay();
	const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - weekday + 1);
	const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
	return { start: isoDate(monday), end: isoDate(sunday) };
}

export function dailyPath(date: Date): string {
	return joinPath(JOURNAL_FOLDER, `${isoDate(date)}.md`);
}

export function weeklyReviewPath(date: Date): string {
	return joinPath(REVIEW_FOLDER, `${isoWeek(date)}.md`);
}

/** Fills `{{date}}`, `{{date:iso}}`, `{{weekday}}`, `{{week}}` and `{{title}}` */
export function renderTemplate(template: string, date: Date, title: string): string {
	const values: Record<string, string> = {
		'date': date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
		'date:iso': isoDate(date),
		'weekday': date.toLocaleDateString('en-GB', { weekday: 'long' }),
		'week': isoWeek(date),
		'title': title
	};
	return template.replace(/\{\{\s*([\w:]+)\s*\}\}/g, (match, key: string) => values[key] ?? match);
}

/** A database's templates live in `Templates/<database name>/` */
export function templateFolder(databaseFolder: string): string {
	return joinPath(TEMPLATE_FOLDER, baseName(databaseFolder));
}

export function templatePath(databaseFolder: string, name: string): string {
	return joinPath(templateFolder(databaseFolder), `${name}.md`);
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

export type TJournalKind = 'daily' | 'weekly';

export interface TWorkspaceSettings {
	/** Folders Today and Weekly review use; `null` for `Journal/` and `Reviews/` */
	journal: Record<TJournalKind, string | null>;
}

/**
 * Reads `kioku.yaml`:
 *
 *   journal:
 *     daily: Daily              # Today opens Daily/YYYY-MM-DD.md
 *     weekly: Weekly reviews    # Weekly review opens Weekly reviews/YYYY-Www.md
 */
export function parseSettings(text: string): TWorkspaceSettings {
	let loaded: unknown = null;
	try {
		loaded = yaml.load(text, { schema: yaml.CORE_SCHEMA });
	} catch {
		// A settings file halfway through an edit uses the defaults
	}
	const journal = isRecord(loaded) && isRecord(loaded['journal']) ? loaded['journal'] : {};
	const folder = (value: unknown): string | null =>
		typeof value === 'string' && value.trim() !== '' ? value.trim().replace(/\/+$/, '') : null;
	return { journal: { daily: folder(journal['daily']), weekly: folder(journal['weekly']) } };
}

/** What a journal database's `database.yaml` says about new pages: its default template and date property */
export function journalDatabase(text: string): {
	defaultTemplate: string | null;
	dateProperty: string | null;
} {
	let loaded: unknown = null;
	try {
		loaded = yaml.load(text, { schema: yaml.CORE_SCHEMA });
	} catch {
		// Treated like a database without a template
	}
	const schema = isRecord(loaded) ? loaded : {};
	const properties = Array.isArray(schema['properties']) ? (schema['properties'] as unknown[]) : [];
	const date = properties.find((p) => isRecord(p) && p['type'] === 'date');
	const template = schema['default_template'];
	return {
		defaultTemplate: typeof template === 'string' && template.trim() !== '' ? template : null,
		dateProperty: isRecord(date) && typeof date['name'] === 'string' ? date['name'] : null
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === 'object' && !Array.isArray(value);
}
