import type { FileEntry } from '@/environment';
import { baseName, rankPages } from '../workspace';

/** What the link search reads of the file tree: titles, and each page's link */
export interface TLinkTree {
	pageTitle: (path: string) => string;
	entry: (path: string) => FileEntry | null;
}

/**
 * How a link names the page or database at `path` between `[[` and `]]`, as Rust writes one (`FileEntry.link`). The
 * `[[` search, the link field and the pages made in a page, by `/page` or Turn into, write links this way.
 */
export function linkOf(tree: TLinkTree, path: string): string {
	return tree.entry(path)?.link ?? path;
}

/**
 * Pages whose title, or file's name, matches `query`, best first as ⌘K ranks them (`rankPages`): the better kind of
 * match, then the pages visited lately, the latest first, as Notion's pickers rank, at most `limit`. Without a query,
 * the pages visited lately, then the rest as listed. The `[[` and `@` search, the link field and Move to list pages this
 * way. ⌘K also ranks by when pages were last edited, which it asks Rust for as it opens; a picker opens with a key
 * typed in the text and goes without it.
 */
export function matchPages(
	pages: readonly string[],
	query: string,
	title: (path: string) => string,
	limit = 8,
	recent: readonly string[] = []
): string[] {
	if (query.trim() === '') {
		const listed = new Set(pages);
		const visited = recent.filter((path) => listed.has(path));
		const first = new Set(visited);
		return [...visited, ...pages.filter((path) => !first.has(path))].slice(0, limit);
	}
	const named = pages.map((path) => ({ path, title: title(path), name: baseName(path) }));
	return rankPages(named, query, limit, { recent: [...recent] }).map((found) => found.path);
}

/**
 * The pages and databases visited lately, the latest first, with the page that introduces each database beside it,
 * since a link names that page where a visit recorded the database
 */
export function visitedTargets(recent: readonly string[], tree: TLinkTree): string[] {
	return recent.flatMap((path) => {
		const entry = tree.entry(path);
		return entry?.kind === 'database' && entry.companion != null ? [path, entry.companion] : [path];
	});
}

/**
 * How a link target's icon shows: its own, else, for a page introducing a database, the database's, as the sidebar
 * shows it, with a database's glyph
 */
export function targetIcon(
	tree: TLinkTree,
	path: string
): { path: string; companion?: string; kind: 'page' | 'database' } {
	const entry = tree.entry(path);
	if (entry?.kind === 'database') {
		return { path, kind: 'database' };
	}
	const companion = entry?.companion != null ? tree.entry(entry.companion) : null;
	return companion?.kind === 'database'
		? { path, companion: companion.path, kind: 'database' }
		: { path, kind: 'page' };
}

/**
 * What `[[`, `@` and the link field link to: pages, and databases, as Notion's search offers them. A database whose page introduces
 * it is that page; one without is its folder, which a link names as it names a page.
 */
export function linkTargets(files: readonly FileEntry[]): string[] {
	const pages = files.filter((f) => f.kind === 'page');
	const introduced = new Set(pages.map((page) => page.companion));
	const databases = files
		.filter((f) => f.kind === 'database' && !introduced.has(f.path))
		.map((f) => f.path);
	return [...pages.map((page) => page.path), ...databases];
}
