import { tryOrTell } from '@/components';
import { pageTitle } from './page-file';
import { findNode, type TTreeNode } from './tree';
import type { WorkspaceCx } from './WorkspaceCx';

/**
 * Moves pages to Trash at once, with Notion's "Moved to Trash", naming the page, and Restore in a toast. Trash brings them back later,
 * and until a version is saved Changes can too.
 */
export async function moveToTrash(workspace: WorkspaceCx, ...nodes: TTreeNode[]): Promise<void> {
	// A page goes with its subpages, and a database with the page that introduces it
	const paths = nodes.flatMap((node) =>
		node.companion != null ? [node.path, node.companion] : [node.path]
	);
	await tryOrTell(`Couldn't move ${what(nodes)} to Trash`, async () => {
		// One step, which the toast's Restore and ⌘Z take back alike
		const step = await workspace.history.action(async () => {
			const restores: (() => Promise<void>)[] = [];
			try {
				for (const path of paths) {
					restores.push(await workspace.remove(path));
				}
			} catch (error) {
				// All or nothing: what went already comes back
				for (const back of restores) {
					await back();
				}
				throw error;
			}
		});
		workspace.history.toast(step, {
			title: `Moved ${what(nodes)} to Trash`,
			label: 'Restore',
			failure: `Couldn't restore ${what(nodes)}`
		});
	});
}

// The pages moved, as a failure names them
function what(nodes: readonly TTreeNode[]): string {
	const [node] = nodes;
	return nodes.length === 1 && node != null ? `“${node.title}”` : `${nodes.length} pages`;
}

/** The sidebar's node for a page or database, or a node of its own for a database row, which has none */
export function nodeOf(workspace: WorkspaceCx, path: string): TTreeNode {
	// A row's page waiting in memory, such as today's, isn't listed yet
	const entry = workspace.entry(path);
	return (
		findNode(workspace.$tree.get(), path) ?? {
			kind: entry == null || entry.kind === 'page' ? 'page' : 'folder',
			path,
			title: pageTitle(path),
			children: [],
			folder: entry?.companion ?? path
		}
	);
}
