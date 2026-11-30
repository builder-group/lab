import { DATABASE_FILE, type FileEntry } from '@/environment';
import { foldText } from '@/lib';
import { pageTitle } from './page-file';

export type TTreeKind = 'folder' | 'page' | 'database';

export interface TTreeNode {
	kind: TTreeKind;
	path: string;
	title: string;
	children: TTreeNode[];
	/**
	 * For a page with subpages, the folder next to it that holds them (`Trips.md` and `Trips/`). For a database,
	 * a page next to its folder that introduces it, as Notion's wrapper pages do.
	 */
	companion?: string;
}

// Files that belong to the workspace but aren't pages people browse
const HIDDEN_AT_ROOT = new Set(['AGENTS.md', 'README.md', 'CLAUDE.md']);

/**
 * Builds the sidebar tree: folders, Markdown pages and databases (folders with a `database.yaml`), in the order
 * `orders` gives each folder, by folder path, `''` for the top level, see `sortChildren`
 */
export function buildTree(entries: FileEntry[], orders: TPageOrders = {}): TTreeNode[] {
	const databases = new Set(
		entries
			.filter((e) => !e.isDir && e.path.endsWith(`/${DATABASE_FILE}`))
			.map((e) => e.path.slice(0, -DATABASE_FILE.length - 1))
	);
	const root: TTreeNode = { kind: 'folder', path: '', title: '', children: [] };
	const byPath = new Map<string, TTreeNode>([['', root]]);

	for (const entry of entries) {
		const parent = entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : '';
		const parentNode = byPath.get(parent);
		// Rows of a database show in its table, not in the sidebar
		if (parentNode == null || parentNode.kind === 'database') {
			continue;
		}
		if (entry.isDir) {
			const kind = databases.has(entry.path) ? 'database' : 'folder';
			const node: TTreeNode = {
				kind,
				path: entry.path,
				title: pageTitle(entry.path),
				children: []
			};
			byPath.set(entry.path, node);
			parentNode.children.push(node);
			continue;
		}
		const isPage = entry.path.toLowerCase().endsWith('.md');
		if (!isPage || (parent === '' && HIDDEN_AT_ROOT.has(entry.path))) {
			continue;
		}
		parentNode.children.push({
			kind: 'page',
			path: entry.path,
			title: pageTitle(entry.path),
			children: []
		});
	}

	mergeCompanions(root);
	sortTree(root, '', orders);
	return root.children;
}

/** The names each folder's pages were put in, by folder, as `order:` keeps them (`commands.pageOrders`) */
export type TPageOrders = Partial<Record<string, string[]>>;

/** The folder holding a node's children: a page's folder of subpages, or a folder's or database's own path */
export function childFolder(node: TTreeNode): string {
	return node.kind === 'page' ? (node.companion ?? node.path.replace(/\.md$/i, '')) : node.path;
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
		const sibling = byPath.get(child.path.replace(/\.md$/i, ''));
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
		sortTree(child, childFolder(child), orders);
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
		const placeA = place.get(foldText(orderName(a.path)));
		const placeB = place.get(foldText(orderName(b.path)));
		if (placeA != null || placeB != null) {
			return (placeA ?? Infinity) - (placeB ?? Infinity);
		}
		// Journal-style folders list newest first, everything else alphabetically
		const isDated = /^\d{4}-/.test(a.path.split('/').pop() ?? '');
		return isDated ? b.path.localeCompare(a.path) : a.title.localeCompare(b.title);
	});
}

/** A node's name in its parent's `order:`: a page's file name without `.md`, a folder's name */
export function orderName(path: string): string {
	return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

/**
 * The node at `path` in `nodes` or below. Each tree is indexed by path on its first lookup, since a tree isn't
 * changed once built and a big workspace's breadcrumbs look up thousands of folders.
 */
export function findNode(nodes: TTreeNode[], path: string): TTreeNode | null {
	let index = indexes.get(nodes);
	if (index == null) {
		index = new Map();
		indexNodes(nodes, index);
		indexes.set(nodes, index);
	}
	return index.get(path) ?? null;
}

const indexes = new WeakMap<TTreeNode[], Map<string, TTreeNode>>();

/** Every node by path, the first in tree order where two share one */
function indexNodes(nodes: TTreeNode[], index: Map<string, TTreeNode>): void {
	for (const node of nodes) {
		if (!index.has(node.path)) {
			index.set(node.path, node);
		}
		indexNodes(node.children, index);
	}
}
