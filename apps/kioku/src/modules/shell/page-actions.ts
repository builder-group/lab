import { toasts } from '@/components';
import { findNode, pageTitle, type TTreeNode, type WorkspaceCx } from '../workspace';

/** Deletes at once, with Undo in a toast. Until a version is saved, Changes can also revert it. */
export async function deleteWithUndo(workspace: WorkspaceCx, node: TTreeNode): Promise<void> {
	// A page goes with its subpages, and a database with the page that introduces it
	const restoreMain = await workspace.remove(node.path);
	const restoreCompanion = node.companion != null ? await workspace.remove(node.companion) : null;
	const restore = async (): Promise<void> => {
		await restoreMain();
		await restoreCompanion?.();
	};
	const id = toasts.add({
		title: `Deleted “${node.title}”`,
		actionProps: {
			children: 'Undo',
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

/** Copies text and says so in a toast */
export function copyText(text: string, what: string): void {
	navigator.clipboard.writeText(text).then(
		() => toasts.add({ title: `Copied ${what}`, type: 'success' }),
		() => toasts.add({ title: `The ${what} couldn't be copied`, type: 'error' })
	);
}
