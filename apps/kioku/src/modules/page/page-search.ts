import type { FileEntry } from '@/environment';
import { foldText, rankMatch } from '@/lib';
import { baseName, pageTitle } from '../workspace';

/**
 * Pages whose name or title matches `query`, best first as `rankMatch` ranks them, at most `limit`. Without a
 * query, the first pages as listed. The `[[` and `@` search and Move to list pages this way.
 */
export function matchPages(pages: readonly string[], query: string, limit = 8): string[] {
	if (query.trim() === '') {
		return pages.slice(0, limit);
	}
	return pages
		.flatMap((path) => {
			const match = rankMatch(baseName(path), query) ?? rankMatch(pageTitle(path), query);
			return match == null ? [] : [{ path, score: match.score }];
		})
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((found) => found.path);
}

/**
 * How a link to `path` is written between `[[` and `]]`: by its file name, with the folder only when another page has
 * the same file name, as writers write a link (SPEC 7.1). The `[[` search and the link field write links this way.
 */
export function linkValue(path: string, pages: readonly string[]): string {
	const title = baseName(path);
	const isShared = pages.some(
		(other) => other !== path && foldText(baseName(other)) === foldText(title)
	);
	return isShared ? path.replace(/\.md$/i, '') : title;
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
