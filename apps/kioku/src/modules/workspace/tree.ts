import type { FileEntry, TreeChange } from '@/environment';
import { baseName, parentPath } from './page-file';

export type TTreeKind = 'folder' | 'page' | 'database';

export interface TTreeNode {
	kind: TTreeKind;
	path: string;
	title: string;
	children: TTreeNode[];
	/** The folder holding its children: a page's folder of subpages, there or not, or a folder's own path */
	folder: string;
	/**
	 * For a page with subpages, the folder next to it that holds them (`Trips.md` and `Trips/`). For a database,
	 * a page next to its folder that introduces it, as Notion's wrapper pages do.
	 */
	companion?: string;
}

/**
 * Builds the sidebar tree from the files as Rust lists them, in the sidebar's order (`file_entries`): folders, pages
 * and databases, without the files at the root that are for the workspace's tools, each named by `title`
 */
export function buildTree(entries: FileEntry[], title: (path: string) => string): TTreeNode[] {
	const root: TTreeNode = { kind: 'folder', path: '', title: '', children: [], folder: '' };
	const byPath = new Map<string, TTreeNode>([['', root]]);

	for (const entry of entries) {
		const parentNode = byPath.get(parentPath(entry.path));
		// Rows of a database show in its table, not in the sidebar
		if (parentNode == null || parentNode.kind === 'database') {
			continue;
		}
		if (entry.kind === 'folder' || entry.kind === 'database') {
			const node: TTreeNode = {
				kind: entry.kind,
				path: entry.path,
				title: title(entry.path),
				children: [],
				folder: entry.path
			};
			byPath.set(entry.path, node);
			parentNode.children.push(node);
			continue;
		}
		if (entry.kind !== 'page' || entry.isHidden) {
			continue;
		}
		parentNode.children.push({
			kind: 'page',
			path: entry.path,
			title: title(entry.path),
			children: [],
			folder: entry.companion ?? entry.path
		});
	}

	mergeCompanions(root);
	return root.children;
}

/**
 * Shows a page and the folder of the same name as one row, like a Notion page with subpages, and a page next to a
 * database as part of the database
 */
function mergeCompanions(node: TTreeNode): void {
	const byPath = new Map(node.children.map((child) => [child.path, child]));
	const merged = new Set<TTreeNode>();
	for (const child of node.children) {
		if (child.kind !== 'page') {
			continue;
		}
		const sibling = byPath.get(child.folder);
		if (sibling == null || sibling.kind === 'page') {
			continue;
		}
		if (sibling.kind === 'folder') {
			child.children = sibling.children;
			child.companion = sibling.path;
			merged.add(sibling);
		} else {
			sibling.companion = child.path;
			merged.add(child);
		}
	}
	node.children = node.children.filter((child) => !merged.has(child));
	node.children.forEach(mergeCompanions);
}

/**
 * The file list `files`, in the sidebar's order (`file_entries`), with what a write's answer says changed
 * (`TreeChange`): the paths gone leave with everything below them, an entry listed already takes the answer's fields
 * in its place, and a new one goes where Rust placed it, right after the entry before it in its folder and what is
 * below that, or first in its folder. It takes time in proportion to the list and the change, also for a folder of
 * thousands of rows moved: the list is split by folder once, each entry goes into its folder's list, and the folders
 * are put together again in the list's order.
 */
export function withChange(files: readonly FileEntry[], change: TreeChange): FileEntry[] {
	const gone = new Set(change.gone);
	const byPath = new Map<string, FileEntry>();
	// The paths in each folder, `''` the top level, in the sidebar's order
	const inFolder = new Map<string, string[]>();
	const folderOf = (folder: string): string[] => {
		let paths = inFolder.get(folder);
		if (paths == null) {
			paths = [];
			inFolder.set(folder, paths);
		}
		return paths;
	};
	for (const file of files) {
		if (gone.size === 0 || !isBelowAny(file.path, gone)) {
			byPath.set(file.path, file);
			folderOf(parentPath(file.path)).push(file.path);
		}
	}
	for (const { after, ...entry } of change.entries) {
		const isListed = byPath.has(entry.path);
		byPath.set(entry.path, entry);
		if (isListed) {
			continue;
		}
		const paths = folderOf(parentPath(entry.path));
		// Rust answers a folder's new entries in order, so most go last, after the one placed just before
		if (after != null && paths[paths.length - 1] === after) {
			paths.push(entry.path);
		} else {
			paths.splice(after == null ? 0 : paths.indexOf(after) + 1, 0, entry.path);
		}
	}
	const out: FileEntry[] = [];
	const pushFolder = (folder: string): void => {
		for (const path of inFolder.get(folder) ?? []) {
			const entry = byPath.get(path);
			if (entry != null) {
				out.push(entry);
				if (entry.isDir) {
					pushFolder(path);
				}
			}
		}
	};
	pushFolder('');
	return out;
}

// Whether `path` is one of `folders` or below one
function isBelowAny(path: string, folders: ReadonlySet<string>): boolean {
	for (let at = path; at !== ''; at = parentPath(at)) {
		if (folders.has(at)) {
			return true;
		}
	}
	return false;
}

/** A node's name in its parent's `order:`: the name of the folder holding its children, which a page shares */
export function orderName(node: TTreeNode): string {
	return baseName(node.folder);
}

/**
 * The node at `path` in `nodes` or below. Each tree is indexed by path on its first lookup, since a tree isn't
 * changed once built and a big workspace's breadcrumbs look up thousands of folders.
 */
export function findNode(nodes: TTreeNode[], path: string): TTreeNode | null {
	return indexOf(nodes, 'path').get(path) ?? null;
}

/** The node in `nodes` or below whose children are in `folder`: a page with its folder of subpages, a folder or a database */
export function findHolder(nodes: TTreeNode[], folder: string): TTreeNode | null {
	return indexOf(nodes, 'folder').get(folder) ?? null;
}

const indexes = {
	path: new WeakMap<TTreeNode[], Map<string, TTreeNode>>(),
	folder: new WeakMap<TTreeNode[], Map<string, TTreeNode>>()
};

function indexOf(nodes: TTreeNode[], key: 'path' | 'folder'): Map<string, TTreeNode> {
	let index = indexes[key].get(nodes);
	if (index == null) {
		index = new Map();
		indexNodes(nodes, key, index);
		indexes[key].set(nodes, index);
	}
	return index;
}

/** Every node by `key`, the first in tree order where two share one */
function indexNodes(
	nodes: TTreeNode[],
	key: 'path' | 'folder',
	index: Map<string, TTreeNode>
): void {
	for (const node of nodes) {
		if (!index.has(node[key])) {
			index.set(node[key], node);
		}
		indexNodes(node.children, key, index);
	}
}
