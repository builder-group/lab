import type { Node } from 'prosemirror-model';
import {
	NodeSelection,
	PluginKey,
	Selection,
	type EditorState,
	type StateField,
	type Transaction
} from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { PLACED } from '../../model/page-source';
import {
	blockRange,
	containsRange,
	parentBlock,
	rangeBlocks,
	selectionRange,
	type TBlock,
	type TBlockRange
} from '../../ops/blocks';
import type { TAttached } from './attached';

/**
 * Notion's blue block selection: runs of sibling blocks, top to bottom, kept as the state of the chrome's plugin
 * (`BLOCK_SELECTION`) and drawn as decorations. ⌘⇧click makes more than one run, and an action on one of the runs
 * acts on all of them, see `runsFor`.
 */
export class BlockSelection {
	constructor(private readonly attached: TAttached) {}

	/** The last of the selected runs of blocks, which arrows and Enter go on from */
	selected(): TBlockRange | null {
		return this.runs().at(-1) ?? null;
	}

	/** Every selected run of sibling blocks, top to bottom; ⌘⇧click makes more than one */
	runs(): TBlockRange[] {
		const view = this.attached.view;
		return view != null ? (blockSelection(view.state) ?? []) : [];
	}

	/** Selects `range`, scrolling the caret into view, see `dispatch` */
	select(range: TBlockRange | TBlockRange[] | null, isScrolling = true): void {
		const view = this.attached.view;
		if (view != null) {
			this.dispatch(view.state.tr, range, isScrolling);
		}
	}

	/** ⇧click on a block: the selection grows to it, at the level where they are siblings */
	extendTo(block: TBlock): void {
		const view = this.attached.view;
		const selected = this.selected();
		if (view == null || selected == null) {
			return;
		}
		const from = Math.min(selected.from, block.pos) + 1;
		const to = Math.max(selected.to - 1, block.pos + 1);
		this.select(selectionRange(view.state.doc, from, to) ?? selected);
	}

	/**
	 * ⌘⇧click: adds the block to the selection as a run of its own, or takes it out of the run holding it, splitting
	 * that run. A block nested in a selected one stays selected with it.
	 */
	toggle(block: TBlock): void {
		const view = this.attached.view;
		const runs = view != null ? toggleRuns(view.state.doc, this.runs(), block) : null;
		if (view != null && runs != null) {
			this.dispatch(view.state.tr, runs.length > 0 ? runs : null);
		}
	}

	/** The selected runs when `range` is one of them, so an action on it acts on all of them; else `range` alone */
	runsFor(range: TBlockRange): TBlockRange[] {
		const runs = this.runs();
		return runs.length > 1 && runs.some((run) => containsRange(run, range)) ? runs : [range];
	}

	/** The blocks of `runsFor(range)` */
	blocksOf(range: TBlockRange): TBlock[] {
		const doc = this.attached.view?.state.doc;
		return doc != null ? this.runsFor(range).flatMap((run) => rangeBlocks(doc, run)) : [];
	}

	/**
	 * Dispatches `tr` with `selection` selected and the caret in its last run, which scrolls into view unless
	 * `isScrolling` is `false`. The caret of a block without text, such as a view, is in the block after it, which can be
	 * far below a tall one.
	 */
	dispatch(
		tr: Transaction,
		selection: TBlockRange | TBlockRange[] | null,
		isScrolling = true
	): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const runs = selection == null ? [] : Array.isArray(selection) ? selection : [selection];
		setBlockSelection(tr, runs.length > 0 ? sortRuns(runs) : null);
		const range = runs.at(-1);
		if (range != null) {
			tr.setSelection(
				Selection.near(tr.doc.resolve(Math.min(range.from + 2, tr.doc.content.size)))
			);
		}
		// Focus first: focusing reads the page's selection back, which would clear a block selection made before it
		if (!view.hasFocus()) {
			view.focus();
		}
		view.dispatch(isScrolling ? tr.scrollIntoView() : tr);
	}
}

/** The key of the chrome's plugin, whose state is the selected runs of sibling blocks, `null` when none is */
export const BLOCK_SELECTION = new PluginKey<TBlockRange[] | null>('kioku-block-selection');

/** The selected runs of blocks in `state`, `null` when none is */
export function blockSelection(state: EditorState): TBlockRange[] | null {
	return BLOCK_SELECTION.getState(state) ?? null;
}

/** Has `tr` select `runs`, or let go of the selection for `null` */
export function setBlockSelection(tr: Transaction, runs: TBlockRange[] | null): Transaction {
	return tr.setMeta(BLOCK_SELECTION, runs);
}

/**
 * The selection's state: what a transaction sets, a block selected by the keys, such as a divider an arrow or
 * Backspace reached, or the runs mapped through a save's spans; any other change lets go of it
 */
export const blockSelectionState: StateField<TBlockRange[] | null> = {
	init: () => null,
	apply: (tr, range) => {
		const meta = tr.getMeta(BLOCK_SELECTION) as TBlockRange[] | null | undefined;
		if (meta !== undefined) {
			return meta;
		}
		const { selection } = tr;
		if (
			tr.selectionSet &&
			selection instanceof NodeSelection &&
			selection.node.type.name === 'block'
		) {
			return [{ from: selection.from, to: selection.to }];
		}
		if (range != null && tr.getMeta(PLACED) != null) {
			return range.map((run) => mapRun(tr.mapping, run));
		}
		return tr.docChanged || tr.selectionSet ? null : range;
	}
};

/** The selected blocks in blue */
export function blockSelectionDecorations(state: EditorState): DecorationSet | null {
	const runs = blockSelection(state);
	if (runs == null) {
		return null;
	}
	return DecorationSet.create(
		state.doc,
		runs.flatMap((run) =>
			rangeBlocks(state.doc, run).map(({ pos, node }) =>
				Decoration.node(
					pos,
					pos + node.nodeSize,
					{ class: 'kioku-block-selected' },
					{ selected: true }
				)
			)
		)
	);
}

/** What the page's element says of the selection to its CSS: that blocks are selected, and that several are */
export function blockSelectionAttributes(state: EditorState): Record<string, string> {
	const runs = blockSelection(state);
	if (runs == null) {
		return {};
	}
	const count = runs.reduce((sum, run) => sum + rangeBlocks(state.doc, run).length, 0);
	return {
		class: `kioku-has-block-selection${count > 1 ? ' kioku-has-blocks-selected' : ''}`
	};
}

/**
 * The runs after ⌘⇧click on `block`, see `BlockSelection.toggle`; `null` when the click changes nothing, as on a block
 * nested in a selected one
 */
export function toggleRuns(doc: Node, runs: TBlockRange[], block: TBlock): TBlockRange[] | null {
	const own = blockRange(block);
	const holder = runs.find((run) => containsRange(run, own));
	if (holder == null) {
		// A block holding selected ones takes their place
		return [...runs.filter((run) => !containsRange(own, run)), own];
	}
	const isMember = rangeBlocks(doc, holder).some((b) => b.pos === block.pos);
	if (!isMember) {
		return null;
	}
	const parts = [
		{ from: holder.from, to: own.from },
		{ from: own.to, to: holder.to }
	].filter((part) => part.to > part.from);
	return [...runs.filter((run) => run !== holder), ...parts];
}

/** Arrows move the block selection, Shift extends it; past a nested group's edge it grows to the parent's level */
export function stepSelection(
	doc: Node,
	selected: TBlockRange,
	direction: -1 | 1,
	isExtending: boolean
): TBlockRange | null {
	const $edge = doc.resolve(direction < 0 ? selected.from : selected.to);
	const next = direction < 0 ? $edge.nodeBefore : $edge.nodeAfter;
	if (next == null) {
		const parent = parentBlock(doc, selected.from);
		if (parent == null) {
			return null;
		}
		if (!isExtending) {
			// Out of a nested group: its parent above, or the block after it below
			const outside = direction < 0 ? parent : blockAfter(doc, parent);
			return outside != null ? blockRange(outside) : null;
		}
		return stepSelection(doc, blockRange(parent), direction, true) ?? blockRange(parent);
	}
	const neighbor =
		direction < 0
			? { from: selected.from - next.nodeSize, to: selected.from }
			: { from: selected.to, to: selected.to + next.nodeSize };
	return isExtending
		? { from: Math.min(selected.from, neighbor.from), to: Math.max(selected.to, neighbor.to) }
		: neighbor;
}

/** A run of blocks after a change, its start and end mapped inward */
export function mapRun(
	mapping: { map: (pos: number, assoc?: number) => number },
	run: TBlockRange
): TBlockRange {
	return { from: mapping.map(run.from, 1), to: mapping.map(run.to, -1) };
}

function sortRuns(runs: TBlockRange[]): TBlockRange[] {
	return [...runs].sort((a, b) => a.from - b.from);
}

/**
 * What Escape selects from a block selection, as Notion's: the block holding the selected ones, such as a toggle, a
 * synced block or a row of columns, a column's own frame skipped as it is no block of its own to a person; `null` at
 * the page's top level, where Escape clears the selection
 */
export function escapeSelection(
	doc: Node,
	selected: TBlockRange,
	isLayoutColumn: (block: TBlock) => boolean
): TBlockRange | null {
	let parent = parentBlock(doc, selected.from);
	while (parent != null && isLayoutColumn(parent)) {
		parent = parentBlock(doc, parent.pos);
	}
	return parent != null ? blockRange(parent) : null;
}

/** The block after a block, or after the nearest block holding it that has one */
function blockAfter(doc: Node, block: TBlock): TBlock | null {
	for (let at: TBlock | null = block; at != null; at = parentBlock(doc, at.pos)) {
		const end = at.pos + at.node.nodeSize;
		const after = doc.resolve(end).nodeAfter;
		if (after?.type.name === 'block') {
			return { pos: end, node: after };
		}
	}
	return null;
}
