import type { Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { mapBlock } from '../ops/blocks';

/*
 * View state that is never written to the file: which toggles are open. Like Notion, every toggle shows closed when a
 * page opens and a new one opens to type into. Positions map through every transaction, so a redraw or a move
 * around a toggle never closes it. A toggle an outside change replaced, such as one an agent wrote a line into, is
 * found again by its key (`blockKey`). When the editor closes, the open toggles are kept for the session by their
 * keys, and come back when the page opens again, also after blocks were added above them meanwhile.
 */

interface TOpen {
	open: ReadonlySet<number>;
}

type TOpenMeta = { open: number[] } | { close: number[] } | { toggle: number };

export const OPEN_KEY = new PluginKey<TOpen>('kioku-kernel-open');

// Marks a transaction whose replaced toggles stay open where a block with the same key takes their place
const BY_KEY = 'kioku-kernel-open-by-key';

// Open toggles of the pages closed this session, by path, as block keys
const SESSION = new Map<string, string[][]>();

export function viewStatePlugin(path: string): Plugin<TOpen> {
	return new Plugin<TOpen>({
		key: OPEN_KEY,
		state: {
			init: (_config, state) => ({
				open: new Set(
					(SESSION.get(path) ?? []).flatMap((key) => {
						const pos = findBlock(state.doc, key);
						return pos != null ? [pos] : [];
					})
				)
			}),
			apply: (tr, value, before) => {
				let open = value.open;
				if (tr.docChanged) {
					const isByKey = tr.getMeta(BY_KEY) === true;
					const mapped = new Set<number>();
					for (const pos of open) {
						const node = before.doc.nodeAt(pos);
						const next = node != null ? mapBlock(tr.mapping, tr.doc, pos, node.nodeSize) : null;
						// A block replaced by one outside change maps onto what took its place, which may be another
						const now = next != null ? tr.doc.nodeAt(next) : null;
						const isSame = node != null && now != null && identity(now) === identity(node);
						const found = isByKey && !isSame ? findBlock(tr.doc, blockKey(before.doc, pos)) : next;
						if (found != null) {
							mapped.add(found);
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
			[...open].map((pos) => blockKey(state.doc, pos))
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

/** Keeps toggles that `tr` replaces open where a block with the same key takes their place, as for outside changes */
export function keepOpenByKey(tr: Transaction): Transaction {
	return tr.setMeta(BY_KEY, true);
}

/**
 * A block's key: for it and each block it is in, its kind, its first line's text and how many blocks before it in
 * the same place have the same two. Blocks added, removed or changed elsewhere leave it as it was, as they wouldn't
 * an index path.
 */
export function blockKey(doc: Node, pos: number): string[] {
	const $pos = doc.resolve(pos);
	const key: string[] = [];
	for (let depth = 0; depth <= $pos.depth; depth++) {
		// Blocks only: the doc's children, and each group's
		if (depth === 0 || $pos.node(depth).type.name === 'group') {
			key.push(keyIn($pos.node(depth), $pos.index(depth)));
		}
	}
	return key;
}

/** The position of the block with `key`, `null` when there is none */
export function findBlock(doc: Node, key: readonly string[]): number | null {
	let container: Node | null = doc;
	// Where the container's blocks start
	let start = 0;
	let found: number | null = null;
	for (const part of key) {
		const index = container == null ? null : indexWithKey(container, part);
		if (container == null || index == null) {
			return null;
		}
		let pos = start;
		for (let i = 0; i < index; i++) {
			pos += container.child(i).nodeSize;
		}
		const node = container.child(index);
		found = pos;
		// A block's group comes after its first child
		container = node.childCount > 1 ? node.child(1) : null;
		start = pos + 1 + node.child(0).nodeSize + 1;
	}
	return found;
}

function identity(node: Node): string {
	return `${String(node.attrs['kind'])}\u0000${node.firstChild?.textContent ?? ''}`;
}

function keyIn(container: Node, index: number): string {
	const id = identity(container.child(index));
	let same = 0;
	for (let i = 0; i < index; i++) {
		if (identity(container.child(i)) === id) {
			same++;
		}
	}
	return `${id}\u0000${same}`;
}

function indexWithKey(container: Node, key: string): number | null {
	const seen = new Map<string, number>();
	for (let i = 0; i < container.childCount; i++) {
		const id = identity(container.child(i));
		const same = seen.get(id) ?? 0;
		seen.set(id, same + 1);
		if (`${id}\u0000${same}` === key) {
			return i;
		}
	}
	return null;
}
