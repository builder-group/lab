import { rankMatch } from '@/lib';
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
