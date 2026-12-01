import { parse } from 'yaml';
import { DATABASE_FILE, SETTINGS_FILE, type PropertyChanges } from '@/environment';

/**
 * A page's text as the window reads it. The window only reads properties; Rust writes them line by line, see
 * `set_properties` and `src-tauri/src/modules/pages/frontmatter.rs`.
 */
export interface TPageFile {
	/** Properties from the YAML frontmatter, empty when there is none */
	properties: Record<string, unknown>;
	/** The frontmatter exactly as written, its `---` lines included, `null` when there is none */
	rawFrontmatter: string | null;
	/**
	 * Whether the frontmatter isn't YAML properties, such as a half-typed edit by hand. Its properties then read
	 * as empty and can't be changed, so writing them never drops the keys that are there.
	 */
	isUnreadable: boolean;
	body: string;
}

// The first line that is `---` again closes it, as in Rust's `frontmatter::split`. A byte order mark before it is
// part of the opening line.
const FRONTMATTER = /^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---(?:\r?\n|$)/;

export function parsePageFile(text: string): TPageFile {
	const match = FRONTMATTER.exec(text);
	if (match == null) {
		return { properties: {}, rawFrontmatter: null, isUnreadable: false, body: text };
	}
	let properties: Record<string, unknown> = {};
	let isUnreadable = false;
	try {
		// Core schema keeps dates as plain strings
		const loaded: unknown = parse(match[1] ?? '', { schema: 'core' });
		if (loaded != null && typeof loaded === 'object' && !Array.isArray(loaded)) {
			properties = loaded as Record<string, unknown>;
		} else if (loaded != null) {
			isUnreadable = true;
		}
	} catch {
		isUnreadable = true;
	}
	return {
		properties,
		rawFrontmatter: match[0],
		isUnreadable,
		body: text.slice(match[0].length)
	};
}

/** The page's text: its frontmatter as written, then its body */
export function pageText(file: TPageFile): string {
	return (file.rawFrontmatter ?? '') + file.body;
}

/** The change that gives property `name` the value a cell or a page's property field picked */
export function propertyChange(
	name: string,
	value: unknown
): { set: Record<string, unknown>; remove: string[] } {
	return value == null || value === ''
		? { set: {}, remove: [name] }
		: { set: { [name]: value }, remove: [] };
}

/**
 * A page's properties as `changes` leave them, for showing a change before Rust writes it: a renamed property and one
 * left with no value keep their place, a new one goes last
 */
export function changedProperties(
	properties: Record<string, unknown>,
	changes: PropertyChanges
): Record<string, unknown> {
	const renames = new Map((changes.rename ?? []).map((r) => [r.from, r.to]));
	const removed = new Set(changes.remove ?? []);
	const set = changes.set ?? {};
	const next = new Map<string, unknown>(
		Object.entries(properties)
			.filter(([name]) => !removed.has(name))
			.map(([name, value]) => [renames.get(name) ?? name, value])
	);
	for (const name of changes.empty ?? []) {
		next.set(name, null);
	}
	for (const [name, value] of Object.entries(set)) {
		next.set(name, value);
	}
	// A `null` in `set` removes the property, as Rust does
	return Object.fromEntries([...next].filter(([name, value]) => value != null || !(name in set)));
}

/** A page's text with Markdown blocks added at the end of its body, after a blank line, as Move to adds them */
export function appendBlocks(text: string, markdown: string): string {
	const file = parsePageFile(text);
	const body = file.body.trimEnd();
	return pageText({
		...file,
		body: `${body === '' ? '' : `${body}\n\n`}${markdown.trim()}\n`
	});
}

export function baseName(path: string): string {
	const name = path.split('/').pop() ?? path;
	return name.replace(/\.md$/i, '');
}

export function parentPath(path: string): string {
	const parts = path.split('/');
	parts.pop();
	return parts.join('/');
}

/** The page or database a file stands for, as titles and breadcrumbs name it: a database's `database.yaml` is its folder */
export function ownerPath(path: string): string {
	return path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`) ? parentPath(path) : path;
}

export function joinPath(...parts: string[]): string {
	return parts.filter((p) => p !== '').join('/');
}

// A dated name, with what follows it in brackets kept, such as the other device's copy that Keep both makes
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})( \(.+\))?$/;
// One formatter for every dated title, since a table formats one per row as it scrolls
const DAY_TITLE = new Intl.DateTimeFormat('en-GB', {
	weekday: 'long',
	day: 'numeric',
	month: 'long',
	year: 'numeric'
});
const ISO_WEEK = /^(\d{4})-W(\d{2})( \(.+\))?$/;

/**
 * Title shown for a page, turning journal file names like `2026-11-27` into readable dates, and
 * `2026-11-27 (other device)` into "Friday, 27 November 2026 (other device)". The workspace's `kioku.yaml` is its
 * settings.
 */
export function pageTitle(path: string): string {
	if (path === SETTINGS_FILE) {
		return 'Workspace settings';
	}
	const name = baseName(path);
	const date = ISO_DATE.exec(name);
	if (date != null) {
		const day = new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
		return `${DAY_TITLE.format(day)}${date[4] ?? ''}`;
	}
	const week = ISO_WEEK.exec(name);
	if (week != null) {
		return `Week ${Number(week[2])}, ${week[1]}${week[3] ?? ''}`;
	}
	return name;
}

/**
 * Whether a page's file name stands for a page without a title: `Untitled`, or `Untitled 2` beside another. Its title
 * shows empty with an "Untitled" placeholder, as Notion's does, and the name is what Rust names a page for an empty
 * title (`files::names` in src-tauri).
 */
export function isUntitledName(name: string): boolean {
	return /^Untitled(?: \d+)?$/.test(name);
}

/** How the sidebar, a tab and the breadcrumb name a page without a title: "New page", as Notion's do */
export function pageName(title: string): string {
	return isUntitledName(title) ? 'New page' : title;
}
