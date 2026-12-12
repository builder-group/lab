import { NodeSelection, Selection, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { emptyBlock } from '../../model/read';
import { blockAttrs } from '../../model/schema';
import {
	blockAround,
	blockAt,
	caretRange,
	flipCheck,
	indent,
	lineEnd,
	outdent,
	shiftRange,
	type TBlock,
	type TBlockRange
} from '../../ops/blocks';
import { cellSelectionKey } from '../../ops/cell-selection';
import { lineAbove, lineBelow, TOGGLE_AND_CHECK_KEYS } from '../../ops/keys';
import { LAST_COLOR_KEYS } from '../../ops/marks';
import { cellAt, cellOf } from '../../ops/table';
import { isKeys } from '../../spec/actions';
import type { BlockRegistry } from '../../spec/registry';
import type { TBlockAttrs, TBlockDefinition } from '../../spec/types';
import { $lastColor } from '../../state/last-color';
import { setOpen, toggleOpen } from '../../state/view-state';
import type { TBlockChromeHost } from '../chrome-host';
import type { BlockActions } from './BlockActions';
import type { BlockGutterCx } from './BlockGutterCx';
import type { BlockMenuCx } from './BlockMenuCx';
import {
	escapeSelection,
	mapRun,
	setBlockSelection,
	stepSelection,
	type BlockSelection
} from './BlockSelection';
import type { TBlockContext } from './context';

/**
 * The keys of the block menu's rows, as Notion's, which the keys, the menu's hints and Settings › Shortcuts read; they
 * act on the selected blocks or the caret's
 */
export const BLOCK_KEYS = {
	menu: { label: 'Block actions', keys: 'Mod-/' },
	duplicate: { label: 'Duplicate', keys: 'Mod-d' },
	// On selected blocks only; without a selection the same key moves the page, see `PAGE_KEYS`
	moveTo: { label: 'Move to…', keys: 'Shift-Mod-p' },
	up: { label: 'Move up', keys: 'Shift-Mod-ArrowUp' },
	down: { label: 'Move down', keys: 'Shift-Mod-ArrowDown' }
} as const;

/**
 * The block chrome's keys, as Notion's, first in the editor's keymap after the page search and the `/` menu: the
 * block menu's search while it shows; ⌘/ and ⌘⇧P for the menu; ⌘D, ⌘⇧↑↓, ⌘⇧H, ⌘C and ⌘X, the blocks' own
 * shortcuts and Turn into's on selected blocks or the caret's; ⌘A, ⌘Enter and arrows past blocks without text; and
 * on selected blocks, Escape, Delete, Enter, Space, arrows and Tab. A table's selected cells take the keys
 * first, see `cellSelectionKey`.
 */
export class BlockKeys {
	private readonly registry: BlockRegistry;
	private readonly host: TBlockChromeHost;
	private readonly selection: BlockSelection;

	/** The keys act through the parts that do the work: `actions`, the block `menu` and the `gutter` */
	constructor(
		context: TBlockContext,
		private readonly actions: BlockActions,
		private readonly menu: BlockMenuCx,
		private readonly gutter: BlockGutterCx
	) {
		({ registry: this.registry, host: this.host, selection: this.selection } = context);
	}

	/** Handles a key pressed in the editor; `true` when it was the chrome's */
	keyDown(view: EditorView, event: KeyboardEvent): boolean {
		if (!view.editable) {
			return false;
		}
		if (this.menu.takeKey(event)) {
			return true;
		}
		this.gutter.noteKey(event);
		const mod = isMac() ? event.metaKey : event.ctrlKey;
		const selected = this.selection.selected();
		if (selected == null && cellSelectionKey(view, event)) {
			return true;
		}
		const range = selected ?? caretRange(view.state);
		if (range != null && isKeys(event, BLOCK_KEYS.menu.keys, isMac())) {
			this.menu.open(range, this.gutter.anchorOf(range));
			return true;
		}
		if (selected != null && isKeys(event, BLOCK_KEYS.moveTo.keys, isMac())) {
			this.menu.open(selected, this.gutter.anchorOf(selected), { isMoving: true });
			return true;
		}
		const shift = isKeys(event, BLOCK_KEYS.up.keys, isMac())
			? -1
			: isKeys(event, BLOCK_KEYS.down.keys, isMac())
				? 1
				: 0;
		if (shift !== 0 && range != null) {
			this.moveKeepingCaret(view, range, shift, selected == null);
			return true;
		}
		// The color picked last, as Notion's ⌘⇧H; on selected text the marks' keymap gives it
		const last = $lastColor.get();
		if (selected != null && last != null && isKeys(event, LAST_COLOR_KEYS, isMac())) {
			for (const run of this.selection.runs()) {
				this.actions.setColor(run, last.key, last.color);
			}
			return true;
		}
		if (range != null && isKeys(event, BLOCK_KEYS.duplicate.keys, isMac())) {
			this.actions.duplicate(range);
			return true;
		}
		if (mod && !event.shiftKey && event.key.toLowerCase() === 'a') {
			return this.selectAll(view);
		}
		if (isKeys(event, TOGGLE_AND_CHECK_KEYS.check.keys, isMac())) {
			return this.modEnter(view, selected);
		}
		const isPlainArrow =
			(event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
			!event.shiftKey &&
			!event.altKey &&
			!event.metaKey &&
			!event.ctrlKey;
		if (isPlainArrow && (selected == null || view.state.selection instanceof NodeSelection)) {
			return this.arrowPast(view, event.key === 'ArrowUp' ? -1 : 1);
		}
		const isCopy = mod && !event.shiftKey && !event.altKey && /^[cx]$/i.test(event.key);
		if (isCopy && selected != null) {
			this.actions.copySelected(null, event.key.toLowerCase() === 'x');
			return true;
		}
		const turn = selected != null ? this.turnKeyOf(event) : null;
		if (selected != null && turn != null) {
			this.actions.turnBlocks(selected, turn.spec, turn.attrs);
			return true;
		}
		const action =
			selected != null
				? this.actions
						.actionsOf(selected)
						.find((a) => a.keys != null && isKeys(event, a.keys, isMac()))
				: undefined;
		if (selected != null && action != null) {
			this.actions.runAction(selected, action.id);
			return true;
		}
		if (selected == null) {
			if (event.key === 'Escape' && range != null) {
				this.selection.select(range);
				return true;
			}
			return false;
		}
		return this.selectedKey(view, event, selected);
	}

	private selectedKey(view: EditorView, event: KeyboardEvent, selected: TBlockRange): boolean {
		switch (event.key) {
			case 'Escape': {
				// Up to the block holding it, as Notion's; at the top level it clears and leaves the page's text
				const container = escapeSelection(
					view.state.doc,
					selected,
					(block) => this.registry.get(blockAttrs(block.node).kind)?.traits?.layout === 'column'
				);
				if (container != null) {
					this.selection.select(container);
					return true;
				}
				view.dispatch(setBlockSelection(view.state.tr, null));
				this.host.onEscapeOut?.();
				return true;
			}
			case 'Backspace':
			case 'Delete':
				this.actions.remove(selected);
				return true;
			case 'Enter': {
				const block = blockAt(view.state.doc, selected.from);
				const isOne = block != null && selected.to === block.pos + block.node.nodeSize;
				if (isOne && this.actions.openLinkRow(block)) {
					return true;
				}
				// A divider, an image or a view stays selected, as Notion's do
				if (block == null || isAtom(block)) {
					return true;
				}
				// An equation opens its TeX in its popover, selected whole
				if (this.isPopoverSource(block)) {
					const code = block.node.firstChild;
					const end = block.pos + 1 + (code?.nodeSize ?? 2) - 1;
					const tr = setBlockSelection(view.state.tr, null);
					view.dispatch(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2, end)));
					return true;
				}
				const tr = setBlockSelection(view.state.tr, null);
				const end = lineEnd(block) ?? selected.from + 1;
				tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
				view.dispatch(tr);
				return true;
			}
			case ' ': {
				const block = blockAt(view.state.doc, selected.from);
				if (block != null && selected.to === block.pos + block.node.nodeSize) {
					this.actions.runPrimary(block);
				}
				return true;
			}
			case 'ArrowUp':
			case 'ArrowDown': {
				const next = stepSelection(
					view.state.doc,
					selected,
					event.key === 'ArrowUp' ? -1 : 1,
					event.shiftKey
				);
				if (next != null) {
					this.selection.select(next);
				}
				return true;
			}
			case 'Tab': {
				// Nests the blocks in the block above, or lifts them, with their nested blocks
				const tr = view.state.tr;
				const moved = this.selection.runsFor(selected).flatMap((run) => {
					const mapped = mapRun(tr.mapping, run);
					const done = event.shiftKey
						? outdent(tr, mapped, this.registry)
						: indent(tr, mapped, this.registry);
					const $moved = done != null ? tr.doc.resolve(done.from) : null;
					if (!event.shiftKey && $moved != null && $moved.depth >= 2) {
						if (this.registry.get(blockAttrs($moved.node(-1)).kind)?.traits?.open != null) {
							setOpen(tr, [$moved.before(-1)], true);
						}
					}
					return done != null ? [{ range: done, steps: tr.steps.length }] : [];
				});
				if (moved.length > 0) {
					this.selection.dispatch(
						tr,
						moved.map(({ range, steps }) => mapRun(tr.mapping.slice(steps), range))
					);
				}
				return true;
			}
			default: {
				// Typing over selected blocks does nothing and keeps them selected, as in Notion, so a stray Escape
				// never sends the next words to the start of the block; Enter goes back to its end
				return event.key.length === 1 && !event.metaKey && !event.ctrlKey;
			}
		}
	}

	/**
	 * ⌘Enter on selected blocks acts on them: opens or closes toggles, checks to-dos, runs one block's primary action,
	 * such as an image's Full screen, or opens a page link. With the caret on a page link's line it opens the page;
	 * toggles and to-dos at the caret are the keys' own.
	 */
	private modEnter(view: EditorView, selected: TBlockRange | null): boolean {
		if (selected == null) {
			const block = blockAround(view.state.doc, view.state.selection.from);
			return block != null && this.actions.openLinkRow(block);
		}
		const blocks = this.selection.blocksOf(selected);
		const only = blocks.length === 1 ? blocks[0] : undefined;
		if (only != null && (this.actions.openLinkRow(only) || this.actions.runPrimary(only))) {
			return true;
		}
		const tr = view.state.tr;
		for (const block of blocks) {
			if (this.registry.get(blockAttrs(block.node).kind)?.traits?.open != null) {
				toggleOpen(tr, block.pos);
			} else {
				flipCheck(tr, block, this.registry);
			}
		}
		this.selection.dispatch(tr, this.selection.runsFor(selected));
		return true;
	}

	/**
	 * Plain ↑ and ↓ from a line's edge onto a divider, an image or a view select it in blue, as in Notion, and the next
	 * arrow goes on past it. ↓ from such a block at the page's end adds a text line below, as from code.
	 */
	private arrowPast(view: EditorView, direction: -1 | 1): boolean {
		const { state } = view;
		const { selection } = state;
		const isPassing = selection instanceof NodeSelection;
		if (!isPassing) {
			const cell = cellAt(state);
			const isInnerRow =
				cell != null && (direction < 0 ? cell.row > 0 : cell.row < cell.table.childCount - 1);
			if (!selection.empty || isInnerRow || !view.endOfTextblock(direction < 0 ? 'up' : 'down')) {
				return false;
			}
		}
		const block = isPassing
			? blockAt(state.doc, selection.from)
			: blockAround(state.doc, selection.from);
		if (block == null) {
			return false;
		}
		const next =
			direction < 0
				? lineAbove(state, block, this.registry)
				: lineBelow(state, block, this.registry);
		const tr = state.tr;
		if (next != null && (isAtom(next) || this.isPopoverSource(next))) {
			view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, next.pos)).scrollIntoView());
			return true;
		}
		if (!isPassing) {
			// WebKit's own arrows don't go into an empty line, such as one Enter at a line's start left above it
			const line = next?.node.firstChild;
			if (next == null || line?.type.name !== 'line' || line.content.size > 0) {
				return false;
			}
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, next.pos + 2)).scrollIntoView());
			return true;
		}
		if (next == null) {
			if (direction > 0) {
				const end = tr.doc.content.size;
				tr.insert(end, emptyBlock(this.registry.defaultBlock.id));
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView());
			}
			return true;
		}
		const first = next.node.firstChild;
		const caret =
			direction > 0
				? Selection.findFrom(tr.doc.resolve(next.pos + 1), 1, true)
				: Selection.findFrom(tr.doc.resolve(next.pos + 1 + (first?.nodeSize ?? 0)), -1, true);
		if (caret != null) {
			view.dispatch(tr.setSelection(caret).scrollIntoView());
		}
		return true;
	}

	/**
	 * ⌘A selects the text the caret is in, a line's, code's or a table cell's, once it is all selected the cell's whole
	 * table, and then every block
	 */
	private selectAll(view: EditorView): boolean {
		const { state } = view;
		const { selection } = state;
		if (this.selection.selected() == null && selection instanceof TextSelection) {
			const start = selection.$from.start();
			const end = selection.$from.end();
			const isSelected = selection.from === start && selection.to === end;
			if (!isSelected && end > start) {
				view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, start, end)));
				return true;
			}
		}
		const table = caretRange(state);
		if (this.selection.selected() == null && cellOf(selection.$from) != null && table != null) {
			this.selection.select(table);
			return true;
		}
		this.selection.select({ from: 0, to: state.doc.content.size });
		return true;
	}

	/** ⌘⇧↑ and ↓ move the blocks, or with the caret in a block, the block with the caret where it was in it */
	private moveKeepingCaret(
		view: EditorView,
		range: TBlockRange,
		direction: -1 | 1,
		isCaret: boolean
	): void {
		const offset = view.state.selection.from - range.from;
		const tr = view.state.tr;
		const moved = shiftRange(tr, range, direction);
		if (moved == null) {
			return;
		}
		if (!isCaret) {
			this.selection.dispatch(tr, moved);
			return;
		}
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(moved.from + offset, moved.to - 1))));
		view.dispatch(tr.scrollIntoView());
	}

	/** The block a spec's shortcut key turns selected blocks into, as ⌘⌥1 makes Heading 1, the keys the caret has */
	private turnKeyOf(event: KeyboardEvent): { spec: TBlockDefinition; attrs: TBlockAttrs } | null {
		for (const spec of this.registry.specs) {
			for (const shortcut of spec.shortcuts ?? []) {
				if (shortcut.keys != null && isKeys(event, shortcut.keys, isMac())) {
					return { spec, attrs: shortcut.attrs ?? {} };
				}
			}
		}
		return null;
	}

	/** Whether a block edits its source in a popover, as an equation does, so arrows select it on their way past */
	private isPopoverSource(block: TBlock): boolean {
		return this.registry.get(blockAttrs(block.node).kind)?.view?.source === 'popover';
	}
}

export function isMac(): boolean {
	return /Mac|iPhone|iPad/.test(navigator.platform);
}

function isAtom(block: TBlock): boolean {
	return block.node.firstChild?.type.name === 'atom';
}
