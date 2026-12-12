import type { Node, ResolvedPos } from 'prosemirror-model';
import {
	Plugin,
	PluginKey,
	TextSelection,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { emptyBlock } from '../model/read';
import { blockAttrs } from '../model/schema';
import { insertInto } from '../ops/blocks';
import { placeholderOf, type BlockRegistry } from '../spec/registry';
import type { TBlockDefinition } from '../spec/types';
import { isOpen, OPEN_KEY } from '../state/view-state';
import { viewOf } from './block-view';

/**
 * What blocks show beyond their nodes:
 *
 * - Empty blocks say their spec's placeholder on an empty line, text's only where the caret is, and an open block
 *   that holds no blocks yet its spec's hint, which a click fills with a first block. See `TBlockDefinition`.
 * - A text line holding only a page link is Notion's link to page, a row that highlights and opens as a whole.
 * - A numbered list counts from its first item's number.
 * - A block with a preview of its source, such as math, shows the source while the caret is in it, once the caret
 *   was placed: a page just opened has its caret at its start, which isn't the person's, so a math or app block first on
 *   the page shows its preview.
 * - A block whose view `marksCaret`, such as a synced block, says when the caret is in it.
 *
 * The decorations that follow from the document are kept in the plugin's state and made again only for the
 * top-level blocks a change touched, and the one after each, whose numbering may follow; on a long page, making
 * them all on every key was most of a keystroke's time. Those that follow the caret are added on each update.
 */
export function decorationsPlugin(registry: BlockRegistry): Plugin<TDecorationsState> {
	const key = new PluginKey<TDecorationsState>('kioku-kernel-decorations');
	return new Plugin<TDecorationsState>({
		key,
		state: {
			init: (_config, state) => ({
				set: DecorationSet.create(state.doc, documentDecorations(state, registry, null)),
				isCaretPlaced: false
			}),
			apply: (tr, current, before, state) => {
				const isCaretPlaced = current.isCaretPlaced || tr.selectionSet;
				return { set: nextDecorations(tr, current.set, before, state, registry), isCaretPlaced };
			}
		},
		props: {
			decorations: (state) => {
				const current = key.getState(state);
				const caret = caretDecorations(state, registry, current?.isCaretPlaced === true);
				return caret.length > 0 ? current?.set.add(state.doc, caret) : current?.set;
			}
		}
	});
}

interface TDecorationsState {
	/** The decorations that follow from the document */
	set: DecorationSet;
	/** Whether a step placed the caret since the page opened, by a click, a key or a jump to a spot */
	isCaretPlaced: boolean;
}

/** `set` after `tr`, made again only for the top-level blocks it touched */
function nextDecorations(
	tr: Transaction,
	set: DecorationSet,
	before: EditorState,
	state: EditorState,
	registry: BlockRegistry
): DecorationSet {
	if (!isSameOpen(tr, before, state)) {
		return DecorationSet.create(state.doc, documentDecorations(state, registry, null));
	}
	if (!tr.docChanged) {
		return set;
	}
	const ranges = touchedBlocks(tr);
	if (!ranges.length) {
		return set;
	}
	let next = set.map(tr.mapping, tr.doc);
	for (const [from, to] of ranges) {
		// Inside the blocks, so the node decorations of the blocks around them stay
		next = next.remove(next.find(from + 1, Math.max(from + 1, to - 1)));
	}
	return next.add(tr.doc, documentDecorations(state, registry, ranges));
}

/**
 * The decorations that follow from the document, for the top-level blocks starting in `ranges`, or for every block
 * when `ranges` is `null`
 */
function documentDecorations(
	state: EditorState,
	registry: BlockRegistry,
	ranges: readonly [number, number][] | null
): Decoration[] {
	const items: Decoration[] = [];
	const visit = (node: Node, pos: number, parent: Node | null, index: number): boolean => {
		if (node.type.name !== 'block') {
			return node.type.name === 'group';
		}
		const attrs = blockAttrs(node);
		const spec = registry.get(attrs.kind);
		const line = node.firstChild;
		const previous = index > 0 ? parent?.child(index - 1) : null;
		// A run of numbered blocks counts from its first one's number
		const isRunStart = previous == null || !isNumbered(registry.get(blockAttrs(previous).kind));
		if (isNumbered(spec) && isRunStart) {
			const start = typeof attrs.data['number'] === 'number' ? attrs.data['number'] : 1;
			// A reset applies before the block's own increment, so the first item shows `start`; `counter-set`
			// applies after it and would show one less
			items.push(
				Decoration.node(pos, pos + node.nodeSize, {
					style: `counter-reset: kk-number ${String(start - 1)}`
				})
			);
		}
		if (registry.isDefault(attrs.kind) && line != null && isLinkRow(line)) {
			items.push(Decoration.node(pos + 1, pos + 1 + line.nodeSize, { class: 'kioku-link-row' }));
		}
		// Text and to-dos say their placeholder only at the caret, see `caretDecorations`
		if (
			spec != null &&
			spec.isPlaceholderAtCaret !== true &&
			line?.type.name === 'line' &&
			line.content.size === 0
		) {
			const text = placeholderOf(spec, attrs.data);
			if (text != null) {
				items.push(Decoration.node(pos + 1, pos + 1 + line.nodeSize, { 'data-placeholder': text }));
			}
		}
		// A block that opens and closes says it only while open; one that is always open, such as a column, always
		const isShown = spec?.traits?.open == null || isOpen(state, pos);
		if (spec?.emptyHint != null && node.childCount === 1 && line != null && isShown) {
			const hint = spec.emptyHint;
			items.push(
				Decoration.widget(
					pos + 1 + line.nodeSize,
					(view, getPos) => emptyHint(view, getPos, hint, registry),
					{ side: 1, key: `empty-${hint}`, ignoreSelection: true }
				)
			);
		}
		return true;
	};
	const { doc } = state;
	let range = 0;
	doc.forEach((child, offset, index) => {
		if (ranges != null) {
			// Ranges are sorted and each spans whole top-level blocks
			while (range < ranges.length && (ranges[range]?.[1] ?? 0) <= offset) {
				range++;
			}
			const current = ranges[range];
			if (current == null || offset < current[0]) {
				return;
			}
		}
		if (visit(child, offset, doc, index)) {
			child.descendants((node, pos, parent, childIndex) =>
				visit(node, offset + 1 + pos, parent, childIndex)
			);
		}
	});
	return items;
}

/** Whether a block counts in a numbered run, as numbered items do */
function isNumbered(spec: TBlockDefinition | null): boolean {
	return spec?.view?.lead === 'number';
}

/**
 * A text line's placeholder where the caret is, the source of a block with a preview while the caret is in it, and
 * the blocks holding the caret whose view marks it
 */
function caretDecorations(
	state: EditorState,
	registry: BlockRegistry,
	isCaretPlaced: boolean
): Decoration[] {
	const items: Decoration[] = [];
	const { selection } = state;
	const head = selection.$head;
	const editing = isCaretPlaced ? editingBlock(head) : null;
	if (editing != null) {
		const node = state.doc.nodeAt(editing);
		const spec = node != null ? registry.get(blockAttrs(node).kind) : null;
		if (
			node != null &&
			viewOf(spec, node)?.preview != null &&
			node.firstChild?.type.name === 'code_text'
		) {
			items.push(Decoration.node(editing, editing + node.nodeSize, { 'data-editing': 'true' }));
		}
	}
	for (let depth = head.depth; depth > 0; depth--) {
		const node = head.node(depth);
		if (
			node.type.name === 'block' &&
			viewOf(registry.get(blockAttrs(node).kind), node)?.marksCaret
		) {
			const pos = head.before(depth);
			items.push(Decoration.node(pos, pos + node.nodeSize, { 'data-caret-within': '' }));
		}
	}
	const line = head.parent;
	if (selection.empty && line.type.name === 'line' && line.content.size === 0 && head.depth >= 2) {
		const block = head.node(head.depth - 1);
		const spec = registry.get(blockAttrs(block).kind);
		const said =
			spec?.isPlaceholderAtCaret === true ? placeholderOf(spec, blockAttrs(block).data) : null;
		if (said != null) {
			const pos = head.before(head.depth);
			items.push(
				Decoration.node(pos, pos + line.nodeSize, { 'data-placeholder': said, 'data-at-caret': '' })
			);
		}
	}
	return items;
}

/**
 * The top-level blocks a transaction changed, with the block after each, as sorted, merged ranges of the new
 * document from the start of the first to the end of the last
 */
function touchedBlocks(tr: Transaction): [number, number][] {
	const changed: [number, number][] = [];
	tr.mapping.maps.forEach((map, index) => {
		const rest = tr.mapping.slice(index + 1);
		map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
			changed.push([rest.map(newStart, -1), rest.map(newEnd, 1)]);
		});
	});
	if (!changed.length) {
		return [];
	}
	const { doc } = tr;
	const blocks: [number, number][] = [];
	let pending = false;
	doc.forEach((child, offset) => {
		const end = offset + child.nodeSize;
		const isTouched = changed.some(([from, to]) => from <= end && to >= offset);
		if (isTouched || pending) {
			const last = blocks.at(-1);
			if (last != null && last[1] === offset) {
				last[1] = end;
			} else {
				blocks.push([offset, end]);
			}
		}
		pending = isTouched;
	});
	return blocks;
}

/** Whether the open toggles are the same blocks as before the transaction */
function isSameOpen(tr: Transaction, before: EditorState, after: EditorState): boolean {
	const old = OPEN_KEY.getState(before)?.open;
	const now = OPEN_KEY.getState(after)?.open;
	if (old === now) {
		return true;
	}
	const mapped = [...(old ?? [])].map((pos) => tr.mapping.map(pos, 1)).sort((a, b) => a - b);
	const current = [...(now ?? [])].sort((a, b) => a - b);
	return mapped.length === current.length && mapped.every((pos, i) => pos === current[i]);
}

/** The position of the innermost block holding the caret */
function editingBlock($head: ResolvedPos): number | null {
	for (let depth = $head.depth; depth > 0; depth--) {
		if ($head.node(depth).type.name === 'block') {
			return $head.before(depth);
		}
	}
	return null;
}

/** Whether a line holds one page link and nothing but spaces besides */
export function isLinkRow(line: Node): boolean {
	let links = 0;
	let isOther = false;
	line.forEach((child) => {
		if (child.type.name === 'wiki_link') {
			links++;
		} else if (!(child.isText && (child.text ?? '').trim() === '')) {
			isOther = true;
		}
	});
	return links === 1 && !isOther;
}

function emptyHint(
	view: EditorView,
	getPos: () => number | undefined,
	text: string,
	registry: BlockRegistry
): HTMLElement {
	const element = document.createElement('div');
	element.className = 'kk-empty-hint';
	element.contentEditable = 'false';
	element.textContent = text;
	element.addEventListener('mousedown', (event) => {
		event.preventDefault();
		const at = getPos();
		if (at == null) {
			return;
		}
		// The widget sits after the block's line; the block starts before it
		const $at = view.state.doc.resolve(at);
		const holder = $at.before($at.depth);
		const tr = view.state.tr;
		const range = insertInto(tr, holder, [emptyBlock(registry.defaultBlock.id)], true);
		tr.setSelection(TextSelection.create(tr.doc, range.from + 2));
		view.dispatch(tr.scrollIntoView());
		view.focus();
	});
	return element;
}
