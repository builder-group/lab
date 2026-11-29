import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { blockAttrs } from '../model/schema';
import { mapBlock } from '../ops/blocks';
import type { BlockRegistry } from '../spec/registry';

/*
 * View state that is never written to the file: which toggles are open. Like Notion, a toggle opened on this device
 * shows open again when its page opens, and a new one opens to type into. Positions map through every transaction,
 * so a redraw or a move around a toggle never closes it. A toggle an outside change replaced, such as one an agent
 * wrote a line into, is found again by its key (`blockKey`). The open toggles are kept by their keys per page, in
 * memory and in localStorage a moment after they change and when the editor closes, so they come back after a
 * reload too, also after blocks were added above them meanwhile.
 */

interface TOpen {
	open: ReadonlySet<number>;
}

type TOpenMeta = { open: number[] } | { close: number[] } | { toggle: number };

export const OPEN_KEY = new PluginKey<TOpen>('kioku-kernel-open');

// Marks a transaction whose replaced toggles stay open where a block with the same key takes their place
const BY_KEY = 'kioku-kernel-open-by-key';

// Open toggles of the pages seen this session, by the page's key, as block keys
const SESSION = new Map<string, string[][]>();
// The same per device, the pages opened last at the end
const STORAGE_KEY = 'kioku.openToggles';
const MAX_PAGES = 300;
const SAVE_DELAY_MS = 500;

/** Keeps which toggles are open; with `page` `null`, as in a part of a page in review, nothing is remembered */
export function viewStatePlugin(page: string | null): Plugin<TOpen> {
	return new Plugin<TOpen>({
		key: OPEN_KEY,
		view: (editor) => {
			let timer = 0;
			const save = (): void => {
				window.clearTimeout(timer);
				if (page != null) {
					rememberOpen(page, editor.state);
				}
			};
			// A reload or a closing window doesn't destroy the editor
			window.addEventListener('pagehide', save);
			return {
				update: (view, before) => {
					const open = OPEN_KEY.getState(view.state)?.open;
					if (page == null || open === OPEN_KEY.getState(before)?.open) {
						return;
					}
					// Opened or closed now; a change of text moves the keys, kept once typing pauses
					if (view.state.doc === before.doc) {
						save();
					} else if (open != null && open.size > 0) {
						window.clearTimeout(timer);
						timer = window.setTimeout(save, SAVE_DELAY_MS);
					}
				},
				destroy: () => {
					window.clearTimeout(timer);
					window.removeEventListener('pagehide', save);
				}
			};
		},
		state: {
			init: (_config, state) => ({
				open: new Set(
					(page == null ? [] : openKeys(page)).flatMap((key) => {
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

/** Keeps the open toggles of the page `page` names, for the session and on this device */
export function rememberOpen(page: string, state: EditorState): void {
	const open = OPEN_KEY.getState(state)?.open;
	if (open == null) {
		return;
	}
	const keys = [...open].map((pos) => blockKey(state.doc, pos));
	SESSION.set(page, keys);
	const stored = readStored();
	if (stored == null) {
		return;
	}
	// The page moves to the end, and the pages opened longest ago go past the limit
	const pages = Object.entries(stored).filter(([name]) => name !== page);
	if (keys.length > 0) {
		pages.push([page, keys]);
	}
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(pages.slice(-MAX_PAGES))));
	} catch {
		// Such as storage that is full or turned off: the session still keeps them
	}
}

function openKeys(page: string): string[][] {
	const known = SESSION.get(page);
	if (known != null) {
		return known;
	}
	return readStored()?.[page] ?? [];
}

/** The open toggles kept on this device, `null` where there is no storage, such as in unit tests */
function readStored(): Record<string, string[][]> | null {
	try {
		if (typeof localStorage === 'undefined') {
			return null;
		}
		const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
		return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, string[][]>)
			: {};
	} catch {
		return null;
	}
}

export function isOpen(state: EditorState, pos: number): boolean {
	return OPEN_KEY.getState(state)?.open.has(pos) ?? false;
}

/** Whether a block that opens and closes, as a toggle does, is closed, so its nested blocks are hidden */
export function isClosed(
	state: EditorState,
	block: { pos: number; node: Node },
	registry: BlockRegistry
): boolean {
	return (
		registry.get(blockAttrs(block.node).kind)?.traits?.open != null && !isOpen(state, block.pos)
	);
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
