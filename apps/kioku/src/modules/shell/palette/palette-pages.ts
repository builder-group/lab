import { IMPORT_REPORT, type FileEntry } from '@/environment';
import { parentPath } from '../../workspace';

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
export function palettePages(
	files: FileEntry[],
	pageTitle: (path: string) => string
): TPalettePage[] {
	const seen = new Set<string>();
	const pages: TPalettePage[] = [];
	// Templates open from their database's New menu
	const shown = files.filter((f) => f.templateOf == null);
	const paths = [
		...shown.filter((f) => f.kind === 'database').map((f) => f.path),
		...shown.filter((f) => f.kind === 'page').map((f) => f.path)
	];
	for (const path of paths) {
		const title = pageTitle(path);
		const key = `${parentPath(path)}/${title}`;
		if (path === IMPORT_REPORT || seen.has(key)) {
			continue;
		}
		seen.add(key);
		pages.push({ path, title });
	}
	return pages;
}
