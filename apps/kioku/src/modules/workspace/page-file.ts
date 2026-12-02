import { commands, DATABASE_FILE, type PageFile, type PropertyChanges } from '@/environment';
import { titleDay, weekTitle } from '@/lib';

/**
 * A page's text as Rust splits it: its properties, its frontmatter as written and its body, see `read_page_file`.
 * The window only reads properties; Rust writes them line by line, see `set_properties`.
 */
export type TPageFile = PageFile;

/** Splits a page's text where every reader of the format does, see `TPageFile` */
export function readPageFile(text: string): Promise<TPageFile> {
	return commands.readPageFile(text);
}

/** The page's text: its frontmatter as written, then its body */
export function pageText(file: TPageFile): string {
	return (file.frontmatter ?? '') + file.body;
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
export async function appendBlocks(text: string, markdown: string): Promise<string> {
	const file = await readPageFile(text);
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
const ISO_WEEK = /^(\d{4})-W(\d{2})( \(.+\))?$/;

/**
 * How a title shows: "Untitled" for an empty one, and a journal title like `2026-11-27` as a readable date,
 * `2026-11-27 (other device)` as "Friday, 27 November 2026 (other device)"
 */
export function shownTitle(name: string): string {
	if (name.trim() === '') {
		return UNTITLED;
	}
	const date = ISO_DATE.exec(name);
	if (date != null) {
		return `${titleDay(name)}${date[4] ?? ''}`;
	}
	const week = ISO_WEEK.exec(name);
	if (week != null) {
		return `${weekTitle(Number(week[1]), Number(week[2]))}${week[3] ?? ''}`;
	}
	return name;
}

/**
 * How a link to `path`, a page or a database's folder, is written between `[[` and `]]`: its path from the
 * workspace's root without `.md`, as writers write a link (the workspace format's "Links and paths"). The `[[`
 * search, the link field and the pages made in a page, by `/page` or Turn into, write links this way.
 */
export function linkValue(path: string): string {
	return path.replace(/\.md$/i, '');
}

/** What an untitled page shows as its title, as `title: ""` reads (the workspace format's "Titles") */
export const UNTITLED = 'Untitled';

/** How the sidebar, a tab and the breadcrumb name a page without a title: "New page", as Notion's do */
export function pageName(title: string): string {
	return title === UNTITLED ? 'New page' : title;
}
