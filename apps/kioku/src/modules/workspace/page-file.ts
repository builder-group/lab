import { DATABASE_FILE, type PageFile } from '@/environment';

/**
 * A page's text as Rust splits it: its properties, its frontmatter as written and its body, see `read_page_file`.
 * The window only reads properties; Rust writes them line by line, see `set_properties`.
 */
export type TPageFile = PageFile;

/** The page's text: its frontmatter as written, then its body */
export function pageText(file: TPageFile): string {
	return (file.frontmatter ?? '') + file.body;
}

/** The change that gives property `name` the value a cell or a page's property field picked */
export function propertyChange(
	name: string,
	value: unknown
): { set: Record<string, unknown>; remove: string[] } {
	return value == null || value === ''
		? { set: {}, remove: [name] }
		: { set: { [name]: value }, remove: [] };
}

export function baseName(path: string): string {
	const name = path.split('/').pop() ?? path;
	return name.replace(/\.md$/i, '');
}

export function parentPath(path: string): string {
	const parts = path.split('/');
	parts.pop();
	return parts.join('/');
}

/**
 * The page or database a file stands for, as titles and breadcrumbs name it: a database's `database.yaml` is its folder
 */
export function ownerPath(path: string): string {
	return isDatabaseFile(path) ? parentPath(path) : path;
}

/** Whether a path is a database's `database.yaml` */
export function isDatabaseFile(path: string): boolean {
	return path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`);
}

export function joinPath(...parts: string[]): string {
	return parts.filter((p) => p !== '').join('/');
}

/**
 * A title as it shows wherever a page is named, its words as Rust gives them (`commands.pageTitles`): "New page" for
 * an empty one, as Notion's
 */
export function pageName(title: string): string {
	return title.trim() === '' ? 'New page' : title;
}
