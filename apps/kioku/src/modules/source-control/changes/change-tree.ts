import type { TReviewItem } from '../review-items';

/** A row of Changes' file tree: a folder holding changed files, or a changed file */
export type TChangeNode =
	| { kind: 'folder'; path: string; name: string; children: TChangeNode[] }
	| { kind: 'file'; item: TReviewItem };

/**
 * Changed files as VS Code's tree: folders first, then files, each by name. A folder whose only child is a folder
 * joins it in one row, "Areas/Health", like VS Code's compact folders.
 */
export function changeTree(items: TReviewItem[]): TChangeNode[] {
	const root: TFolder = { folders: new Map(), files: [] };
	for (const item of items) {
		const parts = item.path.split('/');
		parts.pop();
		let folder = root;
		for (const part of parts) {
			let child = folder.folders.get(part);
			if (child == null) {
				child = { folders: new Map(), files: [] };
				folder.folders.set(part, child);
			}
			folder = child;
		}
		folder.files.push(item);
	}
	return nodesOf(root, '');
}

interface TFolder {
	folders: Map<string, TFolder>;
	files: TReviewItem[];
}

function nodesOf(folder: TFolder, prefix: string): TChangeNode[] {
	const folders = [...folder.folders.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([name, child]): TChangeNode => {
			let path = `${prefix}${name}`;
			let label = name;
			let inner = child;
			// Compact: a folder holding only one folder shows as one row
			while (!inner.files.length && inner.folders.size === 1) {
				const [nextName, next] = [...inner.folders.entries()][0] ?? [];
				if (nextName == null || next == null) {
					break;
				}
				path = `${path}/${nextName}`;
				label = `${label}/${nextName}`;
				inner = next;
			}
			return { kind: 'folder', path, name: label, children: nodesOf(inner, `${path}/`) };
		});
	const files = [...folder.files]
		.sort((a, b) => a.path.localeCompare(b.path))
		.map((item): TChangeNode => ({ kind: 'file', item }));
	return [...folders, ...files];
}
