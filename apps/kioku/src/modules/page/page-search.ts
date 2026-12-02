import type { FileEntry } from '@/environment';
import { rankMatch } from '@/lib';
import { baseName } from '../workspace';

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
 * Pages whose name or title, as `title` gives it, matches `query`, best first as `rankMatch` ranks them, at most
 * `limit`. Without a query, the first pages as listed. The `[[` and `@` search and Move to list pages this way.
 */
export function matchPages(
	pages: readonly string[],
	query: string,
	title: (path: string) => string,
	limit = 8
): string[] {
	if (query.trim() === '') {
		return pages.slice(0, limit);
	}
	return pages
		.flatMap((path) => {
			const match = rankMatch(baseName(path), query) ?? rankMatch(title(path), query);
			return match == null ? [] : [{ path, score: match.score }];
		})
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((found) => found.path);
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
