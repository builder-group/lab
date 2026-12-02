import type { FileEntry } from '@/environment';
import { foldText } from '@/lib';
import { baseName } from './page-file';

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
 * Builds the sidebar tree from the files as Rust lists them: folders, pages and databases, without the files at the
 * root that are for the workspace's tools, each named by `title`, in the order `orders` gives each folder, by folder
 * path, `''` for the top level, see `sortChildren`
 */
export function buildTree(
	entries: FileEntry[],
	orders: TPageOrders,
	title: (path: string) => string
): TTreeNode[] {
	const root: TTreeNode = { kind: 'folder', path: '', title: '', children: [], folder: '' };
	const byPath = new Map<string, TTreeNode>([['', root]]);

	for (const entry of entries) {
		const parent = entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : '';
		const parentNode = byPath.get(parent);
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
	sortTree(root, '', orders);
	return root.children;
}

/** The names each folder's pages were put in, by folder, as `order:` keeps them (`commands.pageOrders`) */
export type TPageOrders = Partial<Record<string, string[]>>;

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

function sortTree(node: TTreeNode, folder: string, orders: TPageOrders): void {
	node.children = sortChildren(node.children, orders[folder] ?? []);
	for (const child of node.children) {
		sortTree(child, child.folder, orders);
	}
}

/**
 * The children in the order the person put them in, `order:` of their parent: the names it lists first, in its
 * order, then the rest as before anything was dragged. A name matches without case or accents, as names on disk
 * compare, and one naming no child is skipped. See docs/decisions/order-in-the-parent.md.
 */
export function sortChildren(children: TTreeNode[], order: string[]): TTreeNode[] {
	const place = new Map<string, number>();
	order.forEach((name, i) => {
		const key = foldText(name);
		if (!place.has(key)) {
			place.set(key, i);
		}
	});
	return [...children].sort((a, b) => {
		const placeA = place.get(foldText(orderName(a)));
		const placeB = place.get(foldText(orderName(b)));
		if (placeA != null || placeB != null) {
			return (placeA ?? Infinity) - (placeB ?? Infinity);
		}
		// Dated pages, such as a journal's, come first and newest first, everything else alphabetically, as
		// `kioku_format::order` reads title order
		const isDated = isDatedNode(a);
		if (isDated !== isDatedNode(b)) {
			return isDated ? -1 : 1;
		}
		return isDated ? b.path.localeCompare(a.path) : a.title.localeCompare(b.title);
	});
}

function isDatedNode(node: TTreeNode): boolean {
	return /^\d{4}-/.test(node.path.split('/').pop() ?? '');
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
