import { parse } from 'yaml';
import { DATABASE_FILE, SETTINGS_FILE, type PropertyChanges } from '@/environment';
import { foldText } from '@/lib';

/**
 * A page's text as the window reads it. The window only reads properties; Rust writes them line by line, see
 * `set_properties` and `crates/kioku-format/src/frontmatter.rs`.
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

// The titles Rust read for the open workspace's pages and databases, by path (`commands.pageTitles`)
let knownTitles: Readonly<Record<string, string>> = {};
// The titles of paths gone since, as they were last read, so what names a page just moved or deleted, such as its
// toast, its row in Changes or its review, names it by its title
let formerTitles: Readonly<Record<string, string>> = {};

/**
 * Sets the titles `titleOf` and `pageTitle` answer, the open workspace's as Rust reads them: `title:` of a page or a
 * database's file, else its file name. `WorkspaceCx` sets them whenever it reads the files, since one workspace is
 * open in a window.
 */
export function setKnownTitles(titles: Readonly<Record<string, string>>): void {
	if (titles !== knownTitles) {
		formerTitles = { ...formerTitles, ...knownTitles };
	}
	knownTitles = titles;
}

/**
 * A page's or database's title as written, `""` for an untitled one: what Rust read, else the file's name, as Rust
 * reads a page without `title:`
 */
export function titleOf(path: string): string {
	return knownTitles[path] ?? formerTitles[path] ?? baseName(path);
}

/**
 * Title shown for a page: its title, "Untitled" for an untitled one, and a journal title like `2026-11-27` as a
 * readable date, `2026-11-27 (other device)` as "Friday, 27 November 2026 (other device)". The workspace's
 * `kioku.yaml` is its settings.
 */
export function pageTitle(path: string): string {
	if (path === SETTINGS_FILE) {
		return 'Workspace settings';
	}
	return shownTitle(titleOf(path));
}

/**
 * How a title shows, as `pageTitle` shows a page's: "Untitled" for an empty one, and a journal title like
 * `2026-11-27` as a readable date
 */
export function shownTitle(name: string): string {
	if (name.trim() === '') {
		return UNTITLED;
	}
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
 * How a link to `path` is written between `[[` and `]]`: by its file name, with the folder only when another of
 * `pages` has the same file name, as writers write a link (SPEC 7.1). The `[[` search, the link field and the pages
 * made in a page, by `/page` or Turn into, write links this way.
 */
export function linkValue(path: string, pages: readonly string[]): string {
	const name = baseName(path);
	const isShared = pages.some(
		(other) => other !== path && foldText(baseName(other)) === foldText(name)
	);
	return isShared ? path.replace(/\.md$/i, '') : name;
}

/** What an untitled page shows as its title, as `title: ""` reads (SPEC 2.1) */
export const UNTITLED = 'Untitled';

/** How the sidebar, a tab and the breadcrumb name a page without a title: "New page", as Notion's do */
export function pageName(title: string): string {
	return title === UNTITLED ? 'New page' : title;
}
