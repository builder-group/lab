import { toasts } from '@/components';
import { pageTitle } from './page-file';
import { findNode, type TTreeNode } from './tree';
import type { WorkspaceCx } from './WorkspaceCx';

/**
 * Moves pages to Trash at once, with Notion's "Moved to Trash" and Restore in a toast. Trash brings them back later,
 * and until a version is saved Changes can too.
 */
export async function moveToTrash(workspace: WorkspaceCx, ...nodes: TTreeNode[]): Promise<void> {
	const restores: (() => Promise<void>)[] = [];
	// One step for ⌘Z, as the toast's Restore brings them all back
	await workspace.history.joined(async () => {
		for (const node of nodes) {
			// A page goes with its subpages, and a database with the page that introduces it
			restores.push(await workspace.remove(node.path));
			if (node.companion != null) {
				restores.push(await workspace.remove(node.companion));
			}
		}
	});
	const restore = async (): Promise<void> => {
		for (const back of restores) {
			await back();
		}
	};
	const id = toasts.add({
		title: 'Moved to Trash',
		actionProps: {
			children: 'Restore',
			onClick: () => {
				toasts.close(id);
				void restore();
			}
		}
	});
}

/** The sidebar's node for a page or database, or a node of its own for a database row, which has none */
export function nodeOf(workspace: WorkspaceCx, path: string): TTreeNode {
	return (
		findNode(workspace.$tree.get(), path) ?? {
			kind: path.endsWith('.md') ? 'page' : 'folder',
			path,
			title: pageTitle(path),
			children: []
		}
	);
}
