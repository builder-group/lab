import { DATABASE_FILE, type FileEntry } from '@/environment';
import { foldText, MATCH_KINDS, rankMatch } from '@/lib';
import { isTemplatePath, pageTitle, parentPath } from '../workspace';

/** The report a Notion import writes, which is about the import rather than the person's notes */
export const IMPORT_REPORT = 'Imported from Notion.md';

/** A page or database ⌘K can open, with its title as the query is matched against it */
export interface TPalettePage {
	path: string;
	title: string;
}

/**
 * Every page and database ⌘K finds, each once by title and parent: a database before a page of the same name, such
 * as the page Notion exports beside a database. The Notion import's report and templates are left out, as in Notion's
 * search; a database's New menu lists its templates. Worked out once per file list, not per key.
 */
export function palettePages(files: FileEntry[]): TPalettePage[] {
	const databases = files
		.filter((f) => f.path.endsWith(`/${DATABASE_FILE}`))
		.map((f) => parentPath(f.path));
	const seen = new Set<string>();
	const pages: TPalettePage[] = [];
	const paths = [
		...databases,
		...files.filter((f) => !f.isDir && f.path.endsWith('.md')).map((f) => f.path)
	];
	for (const path of paths) {
		const title = pageTitle(path);
		const key = `${parentPath(path)}/${title}`;
		if (path === IMPORT_REPORT || isTemplatePath(path) || seen.has(key)) {
			continue;
		}
		seen.add(key);
		pages.push({ path, title });
	}
	return pages;
}

/**
 * The `limit` pages whose titles match `query` best, with the characters it matched. Pages put away (`isRetired`)
 * come after all others. Then the kind of match decides, see `rankMatch`: a title that is the query first, then
 * the pages opened lately among the same kind of match, the latest first, then the pages edited last, then the
 * shorter title or earlier place.
 */
export function rankPages(
	pages: TPalettePage[],
	query: string,
	limit: number,
	context: TRankContext = {}
): { path: string; positions: number[] }[] {
	const { recent = [], edited = new Map<string, number>(), isRetired = () => false } = context;
	const recentRank = new Map(recent.map((path, i) => [path, i]));
	const folded = foldText(query.trim());
	const found: TRanked[] = [];
	for (const page of pages) {
		const match = rankMatch(page.title, query, { wordStarts: true });
		if (match != null) {
			found.push({
				path: page.path,
				positions: match.positions,
				isRetired: isRetired(page.path),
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
				Number(a.isRetired) - Number(b.isRetired) ||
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
	/** Whether a page is put away as archived or deprecated, see `retired_pages` in Rust */
	isRetired?: (path: string) => boolean;
}

interface TRanked {
	path: string;
	positions: number[];
	isRetired: boolean;
	kind: number;
	isExact: boolean;
	recent: number;
	edited: number;
	score: number;
}
