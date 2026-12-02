import { TEMPLATE_FOLDER, type Period } from '@/environment';
import { joinPath } from './page-file';

/** The stretches of time a repeating template makes a page for */
export type TPeriod = Period;

/** A database's templates live in its `_templates/` folder */
export function templateFolder(databaseFolder: string): string {
	return joinPath(databaseFolder, TEMPLATE_FOLDER);
}

/** Files in a database's `_templates/`, which are reached from its New menu rather than browsed, like Notion's */
export function isTemplatePath(path: string): boolean {
	return path.split('/').slice(0, -1).includes(TEMPLATE_FOLDER);
}

/**
 * The database a template page belongs to, the folder its `_templates/` is in, or `null` for a page that isn't a
 * database's template. `databases` are the database folders.
 */
export function templateDatabase(path: string, databases: readonly string[]): string | null {
	const parts = path.split('/');
	const isTemplate = parts.length >= 3 && parts.at(-2) === TEMPLATE_FOLDER && /\.md$/i.test(path);
	if (!isTemplate) {
		return null;
	}
	const folder = parts.slice(0, -2).join('/');
	return databases.includes(folder) ? folder : null;
}
