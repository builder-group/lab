import type { FileEntry } from '@/environment';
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

/** What `pageAncestors` reads of the files, as `FileTree` holds them */
export interface TAncestorFiles {
	$tree: { get: () => TTreeNode[] };
	entry: (path: string) => FileEntry | null;
	has: (path: string) => boolean;
	pageTitle: (path: string) => string;
}

/**
 * The folders above `path`, outermost first, each with what it opens: a database, or the page beside the folder
 * that holds it as subpages, its companion as Rust lists it (`Trips.md` for `Trips/`). Plain folders, such as
 * `Journal`, open nothing.
 */
export function pageAncestors(path: string, files: TAncestorFiles): TAncestor[] {
	const parts = path.split('/').slice(0, -1);
	return parts.map((_part, i) => folderAncestor(parts.slice(0, i + 1).join('/'), files));
}

/**
 * Where the page or database at `path` is, as a picker or a preview says it under its name, as Notion's: the pages and
 * folders above it, the first and last with "…" between, "" at the top
 */
export function pagePlace(path: string, files: TAncestorFiles): string {
	const ancestors = pageAncestors(path, files).map((a) => a.title);
	const shown =
		ancestors.length > 2 ? [ancestors[0], '…', ancestors[ancestors.length - 1]] : ancestors;
	return shown.join(' / ');
}

/**
 * A folder as a breadcrumb names it: a database's folder by the database's title, the folder of a page's subpages by
 * that page's title, else by its name. Every list that names a folder or a page's parent says it this way: crumbs,
 * ⌘K, the pickers, Changes and History.
 */
export function folderTitle(folder: string, files: TAncestorFiles): string {
	return folderAncestor(folder, files).title;
}

function folderAncestor(folder: string, files: TAncestorFiles): TAncestor {
	const title = files.pageTitle(folder);
	if (findNode(files.$tree.get(), folder)?.kind === 'database') {
		return { folder, title, target: folder, kind: 'database' };
	}
	// The folder of a page's subpages is that page, by its title
	const page = files.entry(folder)?.companion;
	if (page != null && files.has(page)) {
		return { folder, title: files.pageTitle(page), target: page, kind: 'page' };
	}
	return { folder, title, target: null, kind: 'folder' };
}
