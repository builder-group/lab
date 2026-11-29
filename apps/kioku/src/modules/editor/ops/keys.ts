import {
	chainCommands,
	deleteSelection,
	newlineInCode,
	selectTextblockEnd,
	selectTextblockStart
} from '@milkdown/kit/prose/commands';
import { redo, undo } from '@milkdown/kit/prose/history';
import { keymap } from '@milkdown/kit/prose/keymap';
import {
	NodeSelection,
	Plugin,
	Selection,
	TextSelection,
	type Command,
	type EditorState,
	type Transaction
} from '@milkdown/kit/prose/state';
import { blockAttrs, nodeType } from '../model/schema';
import type { BlockRegistry } from '../spec/registry';
import {
	hasLine,
	holdsBlocks,
	isCode,
	type TBlockAttrs,
	type TBlockDefinition
} from '../spec/types';
import { isOpen, setOpen, toggleOpen } from '../state/view-state';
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

/*
 * The kernel's keys for text, as Notion has them (see `.local/kioku/research/notion-editor-behaviour.md`): Enter,
 * Shift+Enter, Backspace at a line's start, Delete at its end, Tab and Shift+Tab, ⌘Enter, the ⌘⌥ turn-into keys and
 * the Markdown shortcuts typed at a line's start. Keys on selected blocks belong to the chrome.
 */

export function keysPlugin(registry: BlockRegistry): Plugin[] {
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
			'Enter': chainCommands(newlineInCode, deleteSelectionFirst(enter(registry))),
			'Shift-Enter': hardBreak,
			'Mod-Enter': modEnter,
			'Backspace': chainCommands(deleteSelection, backspace(registry)),
			'Delete': chainCommands(deleteSelection, deleteForward),
			'Tab': tab(registry, 1),
			'Shift-Tab': tab(registry, -1),
			'Mod-z': undo,
			'Shift-Mod-z': redo,
			'Mod-y': redo,
			// The line's start and end, as Milkdown's editor had them, also with Emacs' keys on macOS
			'Home': selectTextblockStart,
			'End': selectTextblockEnd,
			'Ctrl-a': selectTextblockStart,
			'Ctrl-e': selectTextblockEnd
		})
	];
}

// MARK: - Enter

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
		const isLeaving =
			isEmpty && ['bullet', 'numbered', 'todo', 'toggle', 'quote'].includes(spec.id);
		if (isLeaving) {
			// An empty item nested in another item lifts first, then turns into text
			const parent = parentBlock(tr.doc, block.pos);
			const parentSpec = parent != null ? registry.get(blockAttrs(parent.node).kind) : null;
			const isNestedItem =
				parentSpec != null &&
				'native' in parentSpec.markdown &&
				parentSpec.markdown.native === 'item';
			if (isNestedItem && block.node.childCount === 1) {
				const moved = outdent(tr, blockRange(block));
				return moved != null ? tr.setSelection(TextSelection.create(tr.doc, moved.from + 2)) : null;
			}
			turnInto(tr, block.pos, registry.require('text'), {}, registry);
			return tr.setSelection(TextSelection.create(tr.doc, block.pos + 2));
		}
		const rest = tr.doc.slice($from.pos, end).content;
		const group = groupOf(block);
		const isToggle = spec.viewState?.open != null;
		// Like Notion, a callout goes on inside and a quote below, unless it holds blocks already
		const isShowingGroup =
			holdsBlocks(spec) &&
			(isToggle
				? isOpen(state, tr.mapping.invert().map(block.pos))
				: group != null || spec.id === 'callout');
		const next =
			isShowingGroup && !isItem(spec)
				? { spec: registry.require('text'), attrs: {} as TBlockAttrs }
				: isToggle
					? { spec, attrs: { level: attrs.data['level'] } }
					: spec.id === 'heading'
						? { spec: registry.require('text'), attrs: {} }
						: nextKind(registry, spec.id);
		const made = newBlock(next.spec, next.attrs, rest);
		tr.delete($from.pos, end);
		if (isShowingGroup) {
			const range = insertInto(tr, block.pos, [made], true);
			return tr.setSelection(TextSelection.create(tr.doc, range.from + 2)).scrollIntoView();
		}
		const at = block.pos + (tr.doc.nodeAt(block.pos)?.nodeSize ?? block.node.nodeSize);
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
function backspace(registry: BlockRegistry): Command {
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
			if ($from.parent.content.size > 0) {
				return false;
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
			return parent != null ? liftOut(state, block, dispatch) : true;
		}
		if (above.node.firstChild?.type.name !== 'line') {
			// A divider or a block kept as written: selected, as Notion does, so Backspace again deletes it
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
function lineAbove(state: EditorState, block: TBlock): TBlock | null {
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

/** Delete at a line's end pulls the next line's text up, when that block holds nothing else */
const deleteForward: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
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
	const next =
		groupOf(block) != null ? null : state.doc.resolve(block.pos + block.node.nodeSize).nodeAfter;
	if (
		next == null ||
		next.type.name !== 'block' ||
		next.firstChild?.type.name !== 'line' ||
		next.childCount > 1
	) {
		return true;
	}
	const tr = state.tr;
	const nextPos = block.pos + block.node.nodeSize;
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
			if (direction > 0) {
				dispatch?.(state.tr.insertText('\t'));
			}
			return true;
		}
		const range = caretRange(state);
		if (range == null) {
			return true;
		}
		const tr = state.tr;
		const offset = state.selection.from - range.from;
		const moved = direction > 0 ? indent(tr, range, registry) : outdent(tr, range);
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
