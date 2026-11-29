import { TEMPLATE_FOLDER, type Period } from '@/environment';
import { baseName, joinPath } from './page-file';

/** The stretches of time a repeating template makes a page for */
export type TPeriod = Period;

/** A database's templates live in `Templates/<database name>/` */
export function templateFolder(databaseFolder: string): string {
	return joinPath(TEMPLATE_FOLDER, baseName(databaseFolder));
}

/**
 * A template titled @Today, as Notion's daily templates are, with the ` 2` a taken name gets: a page made from it is
 * named and dated by its day, see `templates::is_titled_today` in src-tauri
 */
export function isTodayTemplate(name: string): boolean {
	return /^@today( \d+)?$/i.test(name.trim());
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
