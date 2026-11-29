import type { Period } from '@/environment';
import { baseName, joinPath } from './page-file';

export const TEMPLATE_FOLDER = 'Templates';
/** Workspace settings at the root, see docs/workspace-format.md */
export const SETTINGS_FILE = 'kioku.yaml';

/** The stretches of time a repeating template makes a page for */
export type TPeriod = Period;

/** A database's templates live in `Templates/<database name>/` */
export function templateFolder(databaseFolder: string): string {
	return joinPath(TEMPLATE_FOLDER, baseName(databaseFolder));
}

/** Files in `Templates/`, which are reached from a database's New menu rather than browsed, like Notion's */
export function isTemplatePath(path: string): boolean {
	return path.startsWith(`${TEMPLATE_FOLDER}/`);
}

export function templatePath(databaseFolder: string, name: string): string {
	return joinPath(templateFolder(databaseFolder), `${name}.md`);
}

/**
 * The database a template page belongs to, by its folder `Templates/<database name>/`, or `null` for a page that
 * isn't a database's template. `databases` are the database folders.
 */
export function templateDatabase(path: string, databases: readonly string[]): string | null {
	const parts = path.split('/');
	if (parts.length !== 3 || parts[0] !== TEMPLATE_FOLDER || !/\.md$/i.test(path)) {
		return null;
	}
	return databases.find((folder) => baseName(folder) === parts[1]) ?? null;
}
