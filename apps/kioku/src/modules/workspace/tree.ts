import type { TFileEntry } from '@/environment';
import { pageTitle } from './page-file';

export const DATABASE_FILE = 'database.yaml';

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

/** Builds the sidebar tree: folders, Markdown pages and databases (folders with a `database.yaml`) */
export function buildTree(entries: TFileEntry[]): TTreeNode[] {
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
	sortTree(root);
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

function sortTree(node: TTreeNode): void {
	node.children.sort((a, b) => {
		// Journal-style folders list newest first, everything else alphabetically
		const isDated = /^\d{4}-/.test(a.path.split('/').pop() ?? '');
		return isDated ? b.path.localeCompare(a.path) : a.title.localeCompare(b.title);
	});
	node.children.forEach(sortTree);
}

export function findNode(nodes: TTreeNode[], path: string): TTreeNode | null {
	for (const node of nodes) {
		if (node.path === path) {
			return node;
		}
		const found = findNode(node.children, path);
		if (found != null) {
			return found;
		}
	}
	return null;
}
