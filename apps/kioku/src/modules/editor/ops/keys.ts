import {
	chainCommands,
	deleteSelection,
	newlineInCode,
	selectTextblockEnd,
	selectTextblockStart
} from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import {
	NodeSelection,
	Plugin,
	Selection,
	TextSelection,
	type Command,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { emptyBlock } from '../model/read';
import { blockAttrs, nodeType } from '../model/schema';
import type { BlockRegistry } from '../spec/registry';
import {
	hasLine,
	holdsBlocks,
	isCode,
	type TBlockAttrs,
	type TBlockDefinition
} from '../spec/types';
import { isOpen, OPEN_KEY, setOpen, toggleOpen } from '../state/view-state';
import {
	blockAround,
	blockRange,
	caretRange,
	groupOf,
	indent,
	insertInto,
	lineEnd,
	newBlock,
	nextKind,
	outdent,
	parentBlock,
	removeRange,
	turnInto,
	type TBlock
} from './blocks';
import { cellAt } from './table';

/*
 * The kernel's keys for text, as Notion has them (see `.local/kioku/research/notion-editor-behaviour.md`): Enter,
 * Shift+Enter, Backspace at a line's start, Delete at its end, Tab and Shift+Tab, ⌘Enter, the ⌘⌥ turn-into keys and
 * the Markdown shortcuts typed at a line's start. Keys on selected blocks belong to the chrome.
 */

/** What the keys need of the page around the editor */
export interface TKeysEnv {
	/** Hands the caret to the page's title, at its end; `false` when the page has no title to take it */
	onLeaveTop?: () => boolean;
}

export function keysPlugin(registry: BlockRegistry, env: TKeysEnv = {}): Plugin[] {
	const turnKeys: Record<string, Command> = {};
	for (const spec of registry.specs) {
		for (const shortcut of spec.shortcuts ?? []) {
			if (shortcut.keys != null) {
				turnKeys[shortcut.keys] = turnCaret(registry, spec, shortcut.attrs ?? {});
			}
		}
	}
	return [
		new Plugin({
			props: {
				handleTextInput: (view, from, to, text) =>
					shortcutTyped(view.state, from, to, text, registry, view.dispatch)
			}
		}),
		keymap({
			...turnKeys,
			'Enter': chainCommands(
				sourceDone(registry),
				newlineInCode,
				deleteSelectionFirst(enter(registry))
			),
			'Shift-Enter': chainCommands(newlineInCode, hardBreak),
			'Mod-Enter': modEnter,
			'Mod-Alt-t': toggleAll,
			'Backspace': chainCommands(deleteSelection, backspace(registry, env)),
			'Delete': chainCommands(deleteSelection, deleteForward),
			'Tab': tab(registry, 1),
			'Shift-Tab': tab(registry, -1),
			'ArrowUp': leaveTop(env, 'up'),
			'ArrowLeft': leaveTop(env, 'left'),
			'ArrowDown': lineBelowEnd('down'),
			'ArrowRight': lineBelowEnd('right'),
			'Mod-z': undo,
			'Shift-Mod-z': redo,
			'Mod-y': redo,
			// The line's start and end, also with Emacs' keys on macOS
			'Home': selectTextblockStart,
			'End': selectTextblockEnd,
			'Ctrl-a': selectTextblockStart,
			'Ctrl-e': selectTextblockEnd
		})
	];
}

// MARK: - Enter

/** Enter in a source edited in a popover, such as an equation's TeX, is Done: the block is selected, as in Notion */
function sourceDone(registry: BlockRegistry): Command {
	return (state, dispatch) => {
		const { $from } = state.selection;
		if ($from.parent.type.name !== 'code_text' || $from.depth < 2) {
			return false;
		}
		const block = $from.node(-1);
		if (registry.get(blockAttrs(block).kind)?.view?.source !== 'popover') {
			return false;
		}
		dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, $from.before(-1))));
		return true;
	};
}

/** Enter on a line, after the selection is deleted */
function enter(
	registry: BlockRegistry
): (tr: Transaction, state: EditorState) => Transaction | null {
	return (tr, state) => {
		const { $from } = tr.selection;
		if ($from.parent.type.name !== 'line') {
			return null;
		}
		const block = blockAround(tr.doc, $from.pos);
		const attrs = block != null ? blockAttrs(block.node) : null;
		const spec = attrs != null ? registry.get(attrs.kind) : null;
		const end = block != null ? lineEnd(block) : null;
		if (block == null || attrs == null || spec == null || end == null) {
			return null;
		}
		const isEmpty = $from.parent.content.size === 0;
		const parent = parentBlock(tr.doc, block.pos);
		const parentSpec = parent != null ? registry.get(blockAttrs(parent.node).kind) : null;
		const $block = tr.doc.resolve(block.pos);
		const isLastNested = parent != null && $block.index() === $block.parent.childCount - 1;
		const text = { spec: registry.require('text'), attrs: {} as TBlockAttrs };
		if (!isEmpty && $from.parentOffset === 0) {
			// At the line's start the block moves down unchanged, below an empty block like it
			const above =
				spec.viewState?.open != null
					? { spec, attrs: { level: attrs.data['level'] } }
					: isItem(spec)
						? { spec, attrs: {} }
						: text;
			const made = newBlock(above.spec, above.attrs);
			tr.insert(block.pos, made);
			return tr
				.setSelection(TextSelection.create(tr.doc, $from.pos + made.nodeSize))
				.scrollIntoView();
		}
		const isLeaving =
			isEmpty && ['bullet', 'numbered', 'todo', 'toggle', 'quote'].includes(spec.id);
		if (isLeaving) {
			// An empty item nested in another item lifts first, then turns into text
			const isNestedItem = parentSpec != null && isItem(parentSpec);
			if (isNestedItem && block.node.childCount === 1) {
				const moved = outdent(tr, blockRange(block), registry);
				return moved != null ? tr.setSelection(TextSelection.create(tr.doc, moved.from + 2)) : null;
			}
			turnInto(tr, block.pos, registry.require('text'), {}, registry);
			return tr.setSelection(TextSelection.create(tr.doc, block.pos + 2));
		}
		// An empty last line in a toggle, callout or quote leaves it, so Enter twice gets out, as from a list
		const isLeavingHolder =
			isEmpty &&
			spec.id === 'text' &&
			block.node.childCount === 1 &&
			isLastNested &&
			parentSpec != null &&
			holdsBlocks(parentSpec) &&
			!isItem(parentSpec);
		if (isLeavingHolder) {
			const moved = outdent(tr, blockRange(block));
			return moved != null
				? tr.setSelection(TextSelection.create(tr.doc, moved.from + 2)).scrollIntoView()
				: null;
		}
		const rest = tr.doc.slice($from.pos, end).content;
		const isAtEnd = rest.size === 0;
		const group = groupOf(block);
		const isToggle = spec.viewState?.open != null;
		// Like Notion, a callout goes on inside, and a quote below; a quote's paragraphs read as its own lines
		const isShowingGroup =
			holdsBlocks(spec) &&
			(isToggle
				? isOpen(state, tr.mapping.invert().map(block.pos))
				: spec.id === 'quote'
					? group != null && !isAtEnd
					: group != null || spec.id === 'callout');
		const next =
			isShowingGroup && !isItem(spec)
				? text
				: isToggle
					? // A toggle heading starts text, as a heading does
						attrs.data['level'] != null
						? text
						: { spec, attrs: {} }
					: spec.id === 'heading'
						? text
						: nextKind(registry, spec.id);
		const made = newBlock(next.spec, next.attrs, rest);
		tr.delete($from.pos, end);
		if (isShowingGroup) {
			const range = insertInto(tr, block.pos, [made], true);
			return tr.setSelection(TextSelection.create(tr.doc, range.from + 2)).scrollIntoView();
		}
		// The end of a quote's last paragraph leaves the quote
		const isQuoteEnd =
			isAtEnd && isLastNested && group == null && parent != null && parentSpec?.id === 'quote';
		const after = isQuoteEnd ? parent : block;
		const at = after.pos + (tr.doc.nodeAt(after.pos)?.nodeSize ?? after.node.nodeSize);
		tr.insert(at, made);
		if (next.spec.viewState?.open.whenNew === true) {
			setOpen(tr, [at], true);
		}
		return tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView();
	};
}

function isItem(spec: TBlockDefinition): boolean {
	return 'native' in spec.markdown && spec.markdown.native === 'item';
}

function deleteSelectionFirst(
	run: (tr: Transaction, state: EditorState) => Transaction | null
): Command {
	return (state, dispatch) => {
		const tr = state.tr;
		if (!state.selection.empty) {
			tr.deleteSelection();
		}
		const result = run(tr, state);
		if (result == null) {
			return false;
		}
		dispatch?.(result);
		return true;
	};
}

const hardBreak: Command = (state, dispatch) => {
	if (state.selection.$from.parent.type.name !== 'line') {
		return false;
	}
	dispatch?.(state.tr.replaceSelectionWith(nodeType('hard_break').create()).scrollIntoView());
	return true;
};

/** ⌘Enter: opens or closes the toggle at the caret, checks the to-do at the caret */
const modEnter: Command = (state, dispatch) => {
	const block = blockAround(state.doc, state.selection.from);
	if (block == null) {
		return false;
	}
	const attrs = blockAttrs(block.node);
	if (attrs.kind === 'toggle') {
		dispatch?.(toggleOpen(state.tr, block.pos));
		return true;
	}
	if (attrs.kind === 'todo') {
		dispatch?.(
			state.tr.setNodeMarkup(block.pos, undefined, {
				...attrs,
				data: { ...attrs.data, checked: attrs.data['checked'] !== true }
			})
		);
		return true;
	}
	return false;
};

// MARK: - Backspace and Delete

/** Backspace at a line's start: another kind turns into text; text joins the line above or leaves its parent */
function backspace(registry: BlockRegistry, env: TKeysEnv): Command {
	return (state, dispatch) => {
		const { $from, empty } = state.selection;
		if (!empty || $from.parentOffset !== 0) {
			return false;
		}
		const block = blockAround(state.doc, $from.pos);
		if (block == null) {
			return false;
		}
		const kind = blockAttrs(block.node).kind;
		const tr = state.tr;
		if ($from.parent.type.name === 'code_text') {
			// Code with text never joins the line above
			if ($from.parent.content.size > 0) {
				return true;
			}
			turnInto(tr, block.pos, registry.require('text'), {}, registry);
			dispatch?.(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2)));
			return true;
		}
		if ($from.parent.type.name !== 'line') {
			return false;
		}
		if (kind !== 'text') {
			turnInto(tr, block.pos, registry.require('text'), {}, registry);
			dispatch?.(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2)));
			return true;
		}
		const parent = parentBlock(state.doc, block.pos);
		const $block = state.doc.resolve(block.pos);
		const isLastChild = $block.index() === $block.parent.childCount - 1;
		if (parent != null && isLastChild && $block.index() > 0) {
			const moved = outdent(tr, blockRange(block));
			if (moved != null) {
				dispatch?.(tr.setSelection(TextSelection.create(tr.doc, moved.from + 2)));
				return true;
			}
		}
		const above = lineAbove(state, block);
		if (above == null) {
			if (parent != null) {
				return liftOut(state, block, dispatch);
			}
			// The page's first block: the title takes the caret, and an empty line goes
			const isEmptyLine = $from.parent.content.size === 0 && block.node.childCount === 1;
			if (isEmptyLine && state.doc.childCount > 1 && env.onLeaveTop != null) {
				removeRange(tr, blockRange(block));
				dispatch?.(tr);
			}
			env.onLeaveTop?.();
			return true;
		}
		const first = above.node.firstChild;
		if (first?.type.name === 'code_text' || first?.type.name === 'table') {
			// Code, an equation or a table: the caret goes to its end, and only an empty line goes
			const isEmptyLine = $from.parent.content.size === 0 && block.node.childCount === 1;
			if (isEmptyLine) {
				removeRange(tr, blockRange(block));
			}
			const end = Selection.findFrom(tr.doc.resolve(above.pos + 1 + first.nodeSize), -1, true);
			if (end != null) {
				tr.setSelection(end);
			}
			dispatch?.(tr.scrollIntoView());
			return true;
		}
		if (first?.type.name !== 'line') {
			// A divider, an image, a view or a block kept as written: selected, as Notion does, so Backspace again
			// deletes it
			dispatch?.(tr.setSelection(NodeSelection.create(tr.doc, above.pos)));
			return true;
		}
		const joinAt = lineEnd(above);
		if (joinAt == null) {
			return true;
		}
		const content = $from.parent.content;
		const nested = groupOf(block);
		removeRange(tr, blockRange(block));
		tr.insert(joinAt, content);
		if (nested != null) {
			insertInto(tr, above.pos, nested.node.content.content, false);
		}
		dispatch?.(tr.setSelection(TextSelection.create(tr.doc, joinAt)).scrollIntoView());
		return true;
	};
}

function liftOut(
	state: EditorState,
	block: TBlock,
	dispatch: ((tr: Transaction) => void) | undefined
): boolean {
	const tr = state.tr;
	const moved = outdent(tr, blockRange(block));
	if (moved != null) {
		dispatch?.(tr.setSelection(TextSelection.create(tr.doc, moved.from + 2)));
	}
	return true;
}

/** The block whose line is right above a block's on screen: the deepest last block before it, or its parent */
export function lineAbove(state: EditorState, block: TBlock): TBlock | null {
	const $pos = state.doc.resolve(block.pos);
	const before = $pos.nodeBefore;
	if (before == null) {
		return parentBlock(state.doc, block.pos);
	}
	let found: TBlock = { pos: block.pos - before.nodeSize, node: before };
	for (;;) {
		const group = groupOf(found);
		const isHidden = blockAttrs(found.node).kind === 'toggle' && !isOpen(state, found.pos);
		if (group == null || isHidden) {
			return found;
		}
		const last = group.node.lastChild;
		if (last == null) {
			return found;
		}
		found = { pos: group.pos + group.node.nodeSize - 1 - last.nodeSize, node: last };
	}
}

/**
 * The block whose line is right below a block's line on screen: its first nested block when they show, else the
 * block after it, or after the nearest block holding it that has one
 */
export function lineBelow(state: EditorState, block: TBlock): TBlock | null {
	const group = groupOf(block);
	const isHidden = blockAttrs(block.node).kind === 'toggle' && !isOpen(state, block.pos);
	if (group != null && !isHidden && group.node.firstChild != null) {
		return { pos: group.pos + 1, node: group.node.firstChild };
	}
	for (let at: TBlock | null = block; at != null; at = parentBlock(state.doc, at.pos)) {
		const end = at.pos + at.node.nodeSize;
		const after = state.doc.resolve(end).nodeAfter;
		if (after?.type.name === 'block') {
			return { pos: end, node: after };
		}
	}
	return null;
}

/**
 * Delete at a line's end pulls the text of the line below up, its first nested block's when they show, when that
 * block holds nothing else
 */
const deleteForward: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
	// Code never pulls the block below into itself
	if (
		empty &&
		$from.parent.type.name === 'code_text' &&
		$from.parentOffset === $from.parent.content.size
	) {
		return true;
	}
	if (
		!empty ||
		$from.parent.type.name !== 'line' ||
		$from.parentOffset !== $from.parent.content.size
	) {
		return false;
	}
	const block = blockAround(state.doc, $from.pos);
	if (block == null) {
		return false;
	}
	// The block below on screen: the first nested block when they show, as an open toggle's, else the next one
	const group = groupOf(block);
	const isClosed = blockAttrs(block.node).kind === 'toggle' && !isOpen(state, block.pos);
	const nextPos =
		group != null ? (isClosed ? null : group.pos + 1) : block.pos + block.node.nodeSize;
	const next = nextPos != null ? state.doc.nodeAt(nextPos) : null;
	if (nextPos != null && next?.type.name === 'block' && next.firstChild?.type.name === 'atom') {
		// A divider, an image or a view below is selected, as Backspace selects one above
		dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, nextPos)));
		return true;
	}
	if (
		nextPos == null ||
		next == null ||
		next.type.name !== 'block' ||
		next.firstChild?.type.name !== 'line' ||
		next.childCount > 1
	) {
		return true;
	}
	const tr = state.tr;
	const content = next.firstChild.content;
	removeRange(tr, { from: nextPos, to: nextPos + next.nodeSize });
	tr.insert($from.pos, content);
	dispatch?.(tr.setSelection(TextSelection.create(tr.doc, $from.pos)));
	return true;
};

// MARK: - Tab

/** Tab nests the caret's or selected blocks in the block above; nothing happens where Markdown can't nest */
function tab(registry: BlockRegistry, direction: 1 | -1): Command {
	return (state, dispatch) => {
		if (state.selection.$from.parent.type.name === 'code_text') {
			dispatch?.(direction > 0 ? state.tr.insertText('\t') : outdentCode(state));
			return true;
		}
		const range = caretRange(state);
		if (range == null) {
			return true;
		}
		const tr = state.tr;
		const offset = state.selection.from - range.from;
		const moved = direction > 0 ? indent(tr, range, registry) : outdent(tr, range, registry);
		if (moved == null) {
			return true;
		}
		if (direction > 0) {
			// Into a closed toggle: it opens, so the block stays in sight
			const holder = tr.doc.resolve(moved.from).node(-1);
			const holderPos = tr.doc.resolve(moved.from).before(-1);
			if (holder.type.name === 'block' && blockAttrs(holder).kind === 'toggle') {
				setOpen(tr, [holderPos], true);
			}
		}
		const caret = Math.min(moved.from + offset, moved.to - 1);
		dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(caret))).scrollIntoView());
		return true;
	};
}

/** Shift+Tab in code: the caret's line loses a tab, or up to four spaces, at its start */
function outdentCode(state: EditorState): Transaction {
	const { $from } = state.selection;
	const text = $from.parent.textContent;
	const lineStart = text.lastIndexOf('\n', $from.parentOffset - 1) + 1;
	const indent = /^(\t| {1,4})/.exec(text.slice(lineStart))?.[0] ?? '';
	const at = $from.start() + lineStart;
	return state.tr.delete(at, at + indent.length);
}

// MARK: - Arrows

/**
 * ↑ on the first line of the page's first block, and ← at its start, hand the caret to the title, as in Notion,
 * when the page has one
 */
function leaveTop(env: TKeysEnv, key: 'up' | 'left'): Command {
	return (state, _dispatch, view) => {
		const { $from, empty } = state.selection;
		const isFirstLine = $from.depth === 2 && $from.index(0) === 0 && $from.parent.isTextblock;
		if (!empty || !isFirstLine || env.onLeaveTop == null || view == null) {
			return false;
		}
		const isEdge = key === 'up' ? view.endOfTextblock('up') : $from.parentOffset === 0;
		return isEdge && env.onLeaveTop();
	};
}

/**
 * ↓ on the page's last line, and → at its end, add a text line below when the last block is one the caret can't
 * leave otherwise: code, an equation, a table or a block nested in another. Notion relies on a click below the page
 * for this; it is Kioku's own keyboard form of that click.
 */
function lineBelowEnd(key: 'down' | 'right'): Command {
	return (state, dispatch, view?: EditorView) => {
		const { $from, empty } = state.selection;
		const { doc } = state;
		if (!empty || !$from.parent.isTextblock || view == null || $from.depth < 2) {
			return false;
		}
		const isEdge =
			key === 'down'
				? view.endOfTextblock('down')
				: $from.parentOffset === $from.parent.content.size;
		if (!isEdge || $from.node(1) !== doc.lastChild) {
			return false;
		}
		const cell = cellAt(state);
		const isLastLine =
			cell != null
				? cell.row === cell.table.childCount - 1 &&
					(key === 'down' || cell.column === cell.table.child(cell.row).childCount - 1)
				: Selection.findFrom(doc.resolve($from.after()), 1, true) == null;
		const isOwnLine = cell == null && $from.depth === 2 && $from.parent.type.name === 'line';
		if (!isLastLine || isOwnLine) {
			return false;
		}
		const tr = state.tr.insert(doc.content.size, emptyBlock());
		dispatch?.(
			tr.setSelection(TextSelection.create(tr.doc, doc.content.size + 2)).scrollIntoView()
		);
		return true;
	};
}

// MARK: - Toggles

/** ⌘⌥T opens every toggle on the page, or closes them all when every one is open */
const toggleAll: Command = (state, dispatch) => {
	const toggles: number[] = [];
	state.doc.descendants((node, pos) => {
		if (node.type.name === 'block' && blockAttrs(node).kind === 'toggle') {
			toggles.push(pos);
		}
		return node.type.name === 'block' || node.type.name === 'group';
	});
	if (toggles.length === 0) {
		return false;
	}
	const open = OPEN_KEY.getState(state)?.open;
	const isAllOpen = toggles.every((pos) => open?.has(pos) === true);
	dispatch?.(setOpen(state.tr, toggles, !isAllOpen));
	return true;
};

// MARK: - Turning blocks

/** Turns the caret's block, or the blocks of a selection, into `spec`, keeping the caret */
function turnCaret(registry: BlockRegistry, spec: TBlockDefinition, attrs: TBlockAttrs): Command {
	return (state, dispatch) => {
		const block = blockAround(state.doc, state.selection.from);
		if (block == null) {
			return false;
		}
		const tr = state.tr;
		if (!turnInto(tr, block.pos, spec, attrs, registry)) {
			return true;
		}
		if (spec.viewState?.open.whenNew === true) {
			setOpen(tr, [block.pos], true);
		}
		dispatch?.(
			tr.setSelection(
				Selection.near(tr.doc.resolve(Math.min(state.selection.from, tr.doc.content.size)))
			)
		);
		return true;
	};
}

/**
 * The Markdown shortcuts: `- `, `1. `, `# `, `[] `, `> `, `" ` and the others specs declare, typed at a line's start,
 * turn the line's block; `---` makes a divider with a line below, and three backticks a code block
 */
function shortcutTyped(
	state: EditorState,
	from: number,
	to: number,
	text: string,
	registry: BlockRegistry,
	dispatch: (tr: Transaction) => void
): boolean {
	const $from = state.doc.resolve(from);
	if ($from.parent.type.name !== 'line' || from !== to) {
		return false;
	}
	const typed = $from.parent.textBetween(0, $from.parentOffset, '\n', '￼') + text;
	const block = blockAround(state.doc, from);
	const kind = block != null ? blockAttrs(block.node).kind : null;
	if (
		block == null ||
		kind == null ||
		!['text', 'heading', 'bullet', 'numbered', 'todo'].includes(kind)
	) {
		return false;
	}
	const isWholeLine = $from.parentOffset === $from.parent.content.size;
	if (typed === '---' && isWholeLine && kind === 'text') {
		const divider = registry.get('divider');
		if (divider == null) {
			return false;
		}
		const tr = state.tr;
		const line = newBlock(registry.require('text'), {});
		tr.replaceWith(block.pos, block.pos + block.node.nodeSize, [newBlock(divider), line]);
		const linePos = block.pos + newBlock(divider).nodeSize;
		dispatch(tr.setSelection(TextSelection.create(tr.doc, linePos + 2)).scrollIntoView());
		return true;
	}
	if (typed === '```' && isWholeLine && kind === 'text') {
		const code = registry.specs.find((spec) => isCode(spec));
		if (code == null) {
			return false;
		}
		const tr = state.tr;
		turnInto(tr.delete($from.start(), from), block.pos, code, {}, registry);
		dispatch(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2)));
		return true;
	}
	if (!typed.endsWith(' ')) {
		return false;
	}
	for (const spec of registry.specs) {
		for (const shortcut of spec.shortcuts ?? []) {
			if (shortcut.typed?.includes(typed) !== true || !(hasLine(spec) || isCode(spec))) {
				continue;
			}
			const tr = state.tr.delete($from.start(), from);
			turnInto(tr, block.pos, spec, shortcut.attrs ?? {}, registry);
			if (spec.viewState?.open.whenNew === true) {
				setOpen(tr, [block.pos], true);
			}
			dispatch(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2)));
			return true;
		}
	}
	return false;
}
