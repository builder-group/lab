import { IMPORT_REPORT, type FileEntry } from '@/environment';
import { dateText } from '@/lib';
import { parentPath } from '../../workspace';

/** A page or database ⌘K can open, with its title as the query is matched against it */
export interface TPalettePage {
	path: string;
	title: string;
	/** The title with its dates in full, where they show as Today, Tomorrow or Yesterday, so a day's date finds it too */
	name?: string;
}

/**
 * Every page and database ⌘K finds, each once by title and parent: a database before a page of the same name, such
 * as the page Notion exports beside a database. The Notion import's report and templates are left out, as in Notion's
 * search; a database's New menu lists its templates. Worked out once per file list, not per key.
 */
export function palettePages(
	files: FileEntry[],
	titles: { pageTitle: (path: string) => string; writtenTitleOf: (path: string) => string }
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
		const title = titles.pageTitle(path);
		const key = `${parentPath(path)}/${title}`;
		if (path === IMPORT_REPORT || seen.has(key)) {
			continue;
		}
		seen.add(key);
		const name = datedTitle(titles.writtenTitleOf(path));
		pages.push(name == null ? { path, title } : { path, title, name });
	}
	return pages;
}

// A title as written with its date mentions, such as `@2026-12-10`, in full, "Dec 10, 2026"; `null` without one
function datedTitle(written: string): string | null {
	const dated = written.replace(/@(\d{4}-\d{2}-\d{2})/g, (_mention, day: string) =>
		dateText({ start: day, end: null })
	);
	return dated === written ? null : dated;
}
