import { toastWithUndo, tryOrTell } from '@/components';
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
	const restores: (() => Promise<void>)[] = [];
	const restore = async (): Promise<void> => {
		for (const back of restores) {
			await back();
		}
	};
	const isMoved = await tryOrTell(`Couldn't move ${what(nodes)} to Trash`, () =>
		// One step for ⌘Z, as the toast's Restore brings them all back
		workspace.history.joined(async () => {
			try {
				for (const path of paths) {
					restores.push(await workspace.remove(path));
				}
			} catch (error) {
				// All or nothing: what went already comes back
				await restore();
				throw error;
			}
		})
	);
	if (!isMoved) {
		return;
	}
	// Restore takes the step back as ⌘Z does, so a later ⌘Z doesn't restore the pages a second time
	const step = workspace.history.latest;
	toastWithUndo({
		title: `Moved ${what(nodes)} to Trash`,
		label: 'Restore',
		undo: () => (step != null ? workspace.history.undoStep(step) : restore()),
		failure: `Couldn't restore ${what(nodes)}`
	});
}

// The pages moved, as a failure names them
function what(nodes: readonly TTreeNode[]): string {
	const [node] = nodes;
	return nodes.length === 1 && node != null ? `“${node.title}”` : `${nodes.length} pages`;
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
