import { TEMPLATE_FOLDER, type Period } from '@/environment';
import { joinPath } from './page-file';

/** The stretches of time a repeating template makes a page for */
export type TPeriod = Period;

/** A database's templates live in its `_templates/` folder */
export function templateFolder(databaseFolder: string): string {
	return joinPath(databaseFolder, TEMPLATE_FOLDER);
}
