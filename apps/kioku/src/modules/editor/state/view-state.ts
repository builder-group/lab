import type { Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { mapBlock } from '../ops/blocks';

/*
 * View state that is never written to the file: which toggles are open. Like Notion, every toggle shows closed when a
 * page opens and a new one opens to type into. Positions map through every transaction, so a redraw or a move
 * around a toggle never closes it. When the editor closes, the open toggles are kept for the session by their index
 * paths in the page, and come back when the page opens again.
 */

interface TOpen {
	open: ReadonlySet<number>;
}

type TOpenMeta = { open: number[] } | { close: number[] } | { toggle: number };

export const OPEN_KEY = new PluginKey<TOpen>('kioku-kernel-open');

// Open toggles of the pages closed this session, by path, as index paths such as [3, 0, 2]
const SESSION = new Map<string, number[][]>();

export function viewStatePlugin(path: string): Plugin<TOpen> {
	return new Plugin<TOpen>({
		key: OPEN_KEY,
		state: {
			init: (_config, state) => ({ open: new Set(fromPaths(state.doc, SESSION.get(path) ?? [])) }),
			apply: (tr, value, before) => {
				let open = value.open;
				if (tr.docChanged) {
					const mapped = new Set<number>();
					for (const pos of open) {
						const size = before.doc.nodeAt(pos)?.nodeSize;
						const next = size != null ? mapBlock(tr.mapping, tr.doc, pos, size) : null;
						if (next != null) {
							mapped.add(next);
						}
					}
					open = mapped;
				}
				const meta = tr.getMeta(OPEN_KEY) as TOpenMeta | undefined;
				if (meta == null) {
					return open === value.open ? value : { open };
				}
				const next = new Set(open);
				if ('open' in meta) {
					meta.open.forEach((pos) => next.add(pos));
				} else if ('close' in meta) {
					meta.close.forEach((pos) => next.delete(pos));
				} else if (next.has(meta.toggle)) {
					next.delete(meta.toggle);
				} else {
					next.add(meta.toggle);
				}
				return { open: next };
			}
		},
		props: {
			decorations: (state) => {
				const open = OPEN_KEY.getState(state)?.open;
				if (open == null || open.size === 0) {
					return null;
				}
				const decorations: Decoration[] = [];
				for (const pos of open) {
					const node = state.doc.nodeAt(pos);
					if (node != null) {
						decorations.push(
							Decoration.node(pos, pos + node.nodeSize, { 'data-open': '' }, { open: true })
						);
					}
				}
				return DecorationSet.create(state.doc, decorations);
			}
		}
	});
}

/** Keeps the open toggles of `path` for the session, as the editor closes */
export function rememberOpen(path: string, state: EditorState): void {
	const open = OPEN_KEY.getState(state)?.open;
	if (open != null) {
		SESSION.set(
			path,
			[...open].map((pos) => indexPath(state.doc, pos))
		);
	}
}

export function isOpen(state: EditorState, pos: number): boolean {
	return OPEN_KEY.getState(state)?.open.has(pos) ?? false;
}

export function setOpen(tr: Transaction, positions: number[], isOpenNow: boolean): Transaction {
	return tr.setMeta(OPEN_KEY, isOpenNow ? { open: positions } : { close: positions });
}

export function toggleOpen(tr: Transaction, pos: number): Transaction {
	return tr.setMeta(OPEN_KEY, { toggle: pos });
}

/** The block's index path: its index among the page's blocks, then in each group down to it */
function indexPath(doc: Node, pos: number): number[] {
	const $pos = doc.resolve(pos);
	const path: number[] = [];
	for (let depth = 0; depth <= $pos.depth; depth++) {
		// Indexes of blocks only: the doc's children, and each group's
		if (depth === 0 || $pos.node(depth).type.name === 'group') {
			path.push($pos.index(depth));
		}
	}
	return path;
}

function fromPaths(doc: Node, paths: readonly number[][]): number[] {
	return paths.flatMap((path) => {
		let node: Node = doc;
		let pos = 0;
		for (const [depth, index] of path.entries()) {
			const container = depth === 0 ? node : node.childCount > 1 ? node.child(1) : null;
			if (container == null || index >= container.childCount) {
				return [];
			}
			// Inside a block, its group starts after its first child
			let at = depth === 0 ? 0 : pos + 1 + node.child(0).nodeSize + 1;
			for (let i = 0; i < index; i++) {
				at += container.child(i).nodeSize;
			}
			pos = at;
			node = container.child(index);
		}
		return [pos];
	});
}
