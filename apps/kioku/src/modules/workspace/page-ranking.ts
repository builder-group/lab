import { foldText, MATCH_KINDS, rankMatch } from '@/lib';

/*
 * How a search for pages ranks them, one rule for ⌘K and the pickers that link or move to a page.
 */

/** A page or database a search can find, by its title and, for a link, the name of its file too */
export interface TRankedPage {
	path: string;
	title: string;
	/** Another name it is found by, after its title, such as its file's name, which a link can name it by */
	name?: string;
}

/**
 * The `limit` pages whose titles match `query` best, with the characters it matched, as Notion ranks by relevance
 * and recency: ⌘K's ranking and the `[[`, `@` and link pickers', so the page just visited comes first among equal
 * matches wherever a page is searched. The kind of match decides, see `rankMatch`: a title that is the query first, then
 * the pages opened lately among the same kind of match, the latest first, then the pages edited last, then the
 * shorter title or earlier place.
 */
export function rankPages(
	pages: readonly TRankedPage[],
	query: string,
	limit: number,
	context: TRankContext = {}
): { path: string; positions: number[] }[] {
	const { recent = [], edited = new Map<string, number>() } = context;
	const recentRank = new Map(recent.map((path, i) => [path, i]));
	const folded = foldText(query.trim());
	const found: TRanked[] = [];
	for (const page of pages) {
		const byTitle = rankMatch(page.title, query, { wordStarts: true });
		const match = byTitle ?? (page.name != null ? rankMatch(page.name, query) : null);
		if (match != null) {
			found.push({
				path: page.path,
				positions: byTitle?.positions ?? [],
				kind: MATCH_KINDS.indexOf(match.kind),
				isExact: foldText(page.title) === folded,
				recent: recentRank.get(page.path) ?? Infinity,
				edited: edited.get(page.path) ?? Infinity,
				score: match.score
			});
		}
	}
	return found
		.sort(
			(a, b) =>
				a.kind - b.kind ||
				Number(b.isExact) - Number(a.isExact) ||
				a.recent - b.recent ||
				a.edited - b.edited ||
				b.score - a.score
		)
		.slice(0, limit)
		.map(({ path, positions }) => ({ path, positions }));
}

export interface TRankContext {
	/** Pages and databases opened lately, the latest first */
	recent?: string[];
	/** Each page's and database's place by its last edit, the latest 0, see `pages_by_edit` in Rust */
	edited?: ReadonlyMap<string, number>;
}

interface TRanked {
	path: string;
	positions: number[];
	kind: number;
	isExact: boolean;
	recent: number;
	edited: number;
	score: number;
}
