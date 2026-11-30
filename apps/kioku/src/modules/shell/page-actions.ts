import { toasts } from '@/components';
import { findNode, pageTitle, type TTreeNode, type WorkspaceCx } from '../workspace';

/**
 * Moves a page to Trash at once, with Notion's "Moved to Trash" and Restore in a toast. Trash brings it back later,
 * and until a version is saved Changes can too.
 */
export async function moveToTrash(workspace: WorkspaceCx, node: TTreeNode): Promise<void> {
	// A page goes with its subpages, and a database with the page that introduces it
	const restoreMain = await workspace.remove(node.path);
	const restoreCompanion = node.companion != null ? await workspace.remove(node.companion) : null;
	const restore = async (): Promise<void> => {
		await restoreMain();
		await restoreCompanion?.();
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
