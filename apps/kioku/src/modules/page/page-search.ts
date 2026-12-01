import { foldText, rankMatch } from '@/lib';
import { baseName, pageTitle, parentPath } from '../workspace';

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
 * How a link to `path` is written between `[[` and `]]`: by title, with the folder only when another page has the
 * same title. The `[[` search and the link field write links this way.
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
export function linkTargets(files: readonly { path: string; isDir: boolean }[]): string[] {
	const pages = files.filter((f) => !f.isDir && /\.md$/i.test(f.path)).map((f) => f.path);
	const introduced = new Set(pages.map((path) => path.replace(/\.md$/i, '')));
	const databases = files
		.filter((f) => !f.isDir && /(^|\/)database\.yaml$/.test(f.path))
		.map((f) => parentPath(f.path))
		.filter((folder) => folder !== '' && !introduced.has(folder));
	return [...pages, ...databases];
}
