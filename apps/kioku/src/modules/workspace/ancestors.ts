import { pageTitle } from './page-file';
import { findNode, type TTreeKind, type TTreeNode } from './tree';

/** A folder above a page, as a breadcrumb shows it */
export interface TAncestor {
	/** The folder's path */
	folder: string;
	title: string;
	/** What opening it shows: the database, the page whose subpages it holds, or `null` for a plain folder */
	target: string | null;
	kind: TTreeKind;
}

/**
 * The folders above `path`, outermost first, each with what it opens: a database, or the page beside the folder
 * that holds it as subpages (`Trips.md` for `Trips/`). Plain folders, such as `Journal`, open nothing.
 */
export function pageAncestors(
	path: string,
	tree: TTreeNode[],
	exists: (path: string) => boolean
): TAncestor[] {
	const parts = path.split('/').slice(0, -1);
	return parts.map((_part, i) => {
		const folder = parts.slice(0, i + 1).join('/');
		const title = pageTitle(folder);
		if (findNode(tree, folder)?.kind === 'database') {
			return { folder, title, target: folder, kind: 'database' };
		}
		if (exists(`${folder}.md`)) {
			return { folder, title, target: `${folder}.md`, kind: 'page' };
		}
		return { folder, title, target: null, kind: 'folder' };
	});
}
