import { DATABASE_FILE, type FileEntry } from '@/environment';
import { rankMatch } from '@/lib';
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

/** The `limit` pages whose titles match `query` best, with the characters it matched */
export function rankPages(
	pages: TPalettePage[],
	query: string,
	limit: number
): { path: string; positions: number[] }[] {
	const found: { path: string; positions: number[]; score: number }[] = [];
	for (const page of pages) {
		const match = rankMatch(page.title, query, { scattered: true });
		if (match != null) {
			found.push({ path: page.path, score: match.score, positions: match.positions });
		}
	}
	return found
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map(({ path, positions }) => ({ path, positions }));
}
