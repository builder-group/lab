import { Fragment, Slice, type Node, type ResolvedPos } from 'prosemirror-model';
import {
	Plugin,
	Selection,
	SelectionRange,
	TextSelection,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import type { Mappable } from 'prosemirror-transform';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { leafText } from '../clipboard/to-html';
import { blockAttrs, nodeType } from '../model/schema';
import { addColumn, addRow, cellAt, cellOf, cellRange, copiedCell, removeRow } from './table';

/*
 * A table's cells selected whole, as Notion's simple tables select them: a drag or Shift with the arrows past a cell's
 * edge selects the cells between, and Escape the caret's cell and then its row. One 2px box frames them, no text bar
 * shows, and ⌘C copies them as a table. A selection inside one cell stays text.
 */

/**
 * The cells of one table between two positions, as a rectangle. Its first range is the cell it started in, whose text
 * whatever is typed or pasted replaces, as Notion and spreadsheets do; a formatting key takes every range and a delete
 * clears every one. `isRow` is a whole row, which Escape selects and a delete removes.
 */
export class CellSelection extends Selection {
	/** The cells, by their place in the table */
	readonly area: TCellArea;
	// The box is drawn on the cells, so the browser's own selection is hidden, see `cellSelectionPlugin`
	override visible = false;

	private constructor(
		$anchor: ResolvedPos,
		$head: ResolvedPos,
		area: TCellArea,
		readonly isRow: boolean
	) {
		super($anchor, $head, areaRanges($anchor, area));
		this.area = area;
	}

	/** The cells from the one holding `anchor` to the one holding `head`; `null` unless one table holds both */
	static between(doc: Node, anchor: number, head: number, isRow = false): CellSelection | null {
		const $anchor = doc.resolve(anchor);
		const $head = doc.resolve(head);
		const start = cellOf($anchor);
		const end = cellOf($head);
		if (start == null || end == null || start.tablePos !== end.tablePos) {
			return null;
		}
		const area: TCellArea = {
			tablePos: start.tablePos,
			table: start.table,
			top: Math.min(start.row, end.row),
			bottom: Math.max(start.row, end.row),
			left: isRow ? 0 : Math.min(start.column, end.column),
			right: isRow
				? start.table.child(start.row).childCount - 1
				: Math.max(start.column, end.column)
		};
		return new CellSelection($anchor, $head, area, isRow);
	}

	/** The cells from `anchor` to `head` of the table at `tablePos`, `null` when it has no such cells */
	static of(
		doc: Node,
		tablePos: number,
		anchor: TCellPlace,
		head: TCellPlace = anchor,
		isRow = false
	): CellSelection | null {
		const table = doc.nodeAt(tablePos);
		const start = table != null ? cellRange(table, tablePos, anchor.row, anchor.column) : null;
		const end = table != null ? cellRange(table, tablePos, head.row, head.column) : null;
		return start != null && end != null
			? CellSelection.between(doc, start.from, end.to, isRow)
			: null;
	}

	// Cells without text are still selected, where a selection of text without any is a caret
	override get empty(): boolean {
		return false;
	}

	eq(other: Selection): boolean {
		return (
			other instanceof CellSelection &&
			other.anchor === this.anchor &&
			other.head === this.head &&
			other.isRow === this.isRow
		);
	}

	map(doc: Node, mapping: Mappable): Selection {
		const anchor = mapping.map(this.anchor);
		const head = mapping.map(this.head);
		return (
			CellSelection.between(doc, anchor, head, this.isRow) ?? Selection.near(doc.resolve(head))
		);
	}

	/** The cells as a table in a block of its own, as a paste outside a table takes them */
	override content(): Slice {
		const { table, top, bottom, left, right } = this.area;
		const rows: Node[] = [];
		for (let r = top; r <= bottom; r++) {
			const row = table.child(r);
			const cells: Node[] = [];
			for (let c = left; c <= right && c < row.childCount; c++) {
				cells.push(copiedCell(row.child(c)));
			}
			rows.push(row.type.create(null, cells));
		}
		const align = (table.attrs['align'] as string[]).slice(left, right + 1);
		const block = this.$anchor.doc.resolve(this.area.tablePos).parent;
		return new Slice(
			Fragment.from(
				nodeType('block').create(
					{ kind: blockAttrs(block).kind },
					table.type.create({ align }, rows)
				)
			),
			0,
			0
		);
	}

	/** The cells' text as spreadsheets copy it, a tab between cells and a line per row */
	text(): string {
		const lines: string[] = [];
		this.content().content.descendants((node) => {
			if (node.type.name === 'table_row') {
				const cells: string[] = [];
				node.forEach((cell) => {
					const text = cell.textBetween(0, cell.content.size, ' ', leafText);
					cells.push(text.replace(/\s*\n\s*/g, ' '));
				});
				lines.push(cells.join('\t'));
			}
			return node.type.name !== 'table_row';
		});
		return lines.join('\n');
	}

	override replace(tr: Transaction, content: Slice = Slice.empty): void {
		if (content.size > 0) {
			tr.setSelection(this.firstText(tr.doc)).replaceSelection(content);
			return;
		}
		// From the last cell up, so the positions of those above stay
		const cells = [...this.ranges].sort((a, b) => b.$from.pos - a.$from.pos);
		for (const { $from, $to } of cells) {
			tr.delete($from.pos, $to.pos);
		}
	}

	override replaceWith(tr: Transaction, node: Node): void {
		tr.setSelection(this.firstText(tr.doc)).replaceSelectionWith(node, false);
	}

	override getBookmark(): TCellBookmark {
		return cellBookmark(this.anchor, this.head, this.isRow);
	}

	toJSON(): Record<string, unknown> {
		return { type: 'cells', anchor: this.anchor, head: this.head, isRow: this.isRow };
	}

	/** The text of the cell it started in */
	private firstText(doc: Node): TextSelection {
		return TextSelection.create(doc, this.from, this.to);
	}
}

/** Where a cell is in its table */
interface TCellPlace {
	row: number;
	column: number;
}

/** A rectangle of a table's cells, its edges included */
interface TCellArea {
	/** The position before the table node, inside its block */
	tablePos: number;
	table: Node;
	top: number;
	bottom: number;
	left: number;
	right: number;
}

/** The text of every cell in `area`, the one holding `$anchor` first */
function areaRanges($anchor: ResolvedPos, area: TCellArea): SelectionRange[] {
	const { doc } = $anchor;
	const ranges: SelectionRange[] = [];
	for (let row = area.top; row <= area.bottom; row++) {
		for (let column = area.left; column <= area.right; column++) {
			const range = cellRange(area.table, area.tablePos, row, column);
			if (range == null) {
				continue;
			}
			const cell = new SelectionRange(doc.resolve(range.from), doc.resolve(range.to));
			if ($anchor.pos >= range.from && $anchor.pos <= range.to) {
				ranges.unshift(cell);
			} else {
				ranges.push(cell);
			}
		}
	}
	return ranges;
}

type TCellBookmark = ReturnType<Selection['getBookmark']>;

// So ⌘Z gives the cells their selection back
function cellBookmark(anchor: number, head: number, isRow: boolean): TCellBookmark {
	return {
		map: (mapping) => cellBookmark(mapping.map(anchor), mapping.map(head), isRow),
		resolve: (doc) =>
			CellSelection.between(doc, anchor, head, isRow) ?? Selection.near(doc.resolve(head))
	};
}

// MARK: - The plugin

/** Selects cells where text would be selected across them, frames them and keeps them selected while they are */
export function cellSelectionPlugin(): Plugin {
	return new Plugin({
		// A drag, Shift with the arrows or a Shift-click selects text in the browser first
		appendTransaction: (_transactions, _before, state) => {
			const { selection } = state;
			if (!(selection instanceof TextSelection) || selection.$from.sameParent(selection.$to)) {
				return null;
			}
			const cells = CellSelection.between(state.doc, selection.anchor, selection.head);
			return cells != null ? state.tr.setSelection(cells) : null;
		},
		props: {
			decorations: cellDecorations,
			attributes: (state): Record<string, string> =>
				state.selection instanceof CellSelection ? { class: 'kk-has-cell-selection' } : {},
			// The browser's selection under the cells read back, as after focus returns, is still the cells
			createSelectionBetween: (view, $anchor, $head) => {
				const { selection } = view.state;
				return selection instanceof CellSelection &&
					selection.anchor === $anchor.pos &&
					selection.head === $head.pos
					? selection
					: null;
			},
			handleDOMEvents: {
				// A press starts over: on the hidden selection, the browser would drag its text instead
				mousedown: (view, event) => {
					const { selection } = view.state;
					if (selection instanceof CellSelection && event.button === 0 && !event.shiftKey) {
						view.dispatch(
							view.state.tr.setSelection(TextSelection.create(view.state.doc, selection.head))
						);
					}
					return false;
				}
			}
		}
	});
}

/**
 * The selected cells, each with the edges of the box it draws, else the cell that holds the caret, `kk-cell-caret`,
 * which table.css rings lightly while the editor has focus, as Notion's simple table frames the cell being edited
 */
function cellDecorations(state: EditorState): DecorationSet | null {
	const { selection } = state;
	if (selection instanceof CellSelection) {
		return DecorationSet.create(state.doc, areaDecorations(selection));
	}
	const at = selection.$from.sameParent(selection.$to) ? cellAt(state) : null;
	const range = at != null ? cellRange(at.table, at.tablePos, at.row, at.column) : null;
	return range != null
		? DecorationSet.create(state.doc, [
				Decoration.node(range.from - 1, range.to + 1, { class: 'kk-cell-caret' })
			])
		: null;
}

function areaDecorations(selection: CellSelection): Decoration[] {
	const { table, tablePos, top, bottom, left, right } = selection.area;
	const cells: Decoration[] = [];
	for (let row = top; row <= bottom; row++) {
		for (let column = left; column <= right; column++) {
			const range = cellRange(table, tablePos, row, column);
			if (range == null) {
				continue;
			}
			const edges = [
				row === top && 'top',
				row === bottom && 'bottom',
				column === left && 'left',
				column === right && 'right'
			].filter((edge) => edge !== false);
			cells.push(
				Decoration.node(range.from - 1, range.to + 1, {
					'class': selection.isRow ? 'kk-cell-selected kk-row-selected' : 'kk-cell-selected',
					'data-edges': edges.join(' ')
				})
			);
		}
	}
	return cells;
}

// MARK: - Keys

/**
 * Keys on selected cells, as Notion's simple tables have them, and Escape in a cell; `true` when they were the
 * table's. On cells: Escape selects one cell's row, and of more lets the block chrome select the table, Enter edits
 * the last with the caret at its end, Backspace and Delete clear them, the arrows select the cell beside the last and
 * Shift with them every cell up to it. On a row: Escape lets the block chrome select the table, Backspace and Delete
 * remove the row, and ↑ and ↓ select the row beside it.
 */
export function cellSelectionKey(view: EditorView, event: KeyboardEvent): boolean {
	const { state } = view;
	const { selection } = state;
	const isMod = event.metaKey || event.ctrlKey || event.altKey;
	const at = cellAt(state);
	if (at == null || isMod) {
		return false;
	}
	const { tablePos } = at;
	const select = (tr: Transaction, next: CellSelection | null): true => {
		if (next != null) {
			view.dispatch(tr.setSelection(next).scrollIntoView());
		}
		return true;
	};
	if (!(selection instanceof CellSelection)) {
		const isEscape = event.key === 'Escape' && !event.shiftKey;
		return isEscape && selection.$from.sameParent(selection.$to)
			? select(state.tr, CellSelection.of(state.doc, tablePos, at))
			: false;
	}
	const { isRow, area } = selection;
	switch (event.key) {
		case 'Escape': {
			const isOne = area.top === area.bottom && area.left === area.right;
			return !isRow && isOne
				? select(state.tr, CellSelection.of(state.doc, tablePos, at, at, true))
				: false;
		}
		case 'Enter': {
			const range = cellRange(at.table, tablePos, at.row, at.column);
			if (!isRow && !event.shiftKey && range != null) {
				view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, range.to)));
			}
			return isRow || !event.shiftKey;
		}
		case 'Backspace':
		case 'Delete':
			view.dispatch(
				(isRow
					? removeRow(state.tr, tablePos, at.row)
					: state.tr.deleteSelection()
				).scrollIntoView()
			);
			return true;
		case 'ArrowUp':
		case 'ArrowDown':
		case 'ArrowLeft':
		case 'ArrowRight': {
			const isVertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
			if (isRow && !isVertical) {
				return true;
			}
			const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
			const head: TCellPlace = {
				row: at.row + (isVertical ? step : 0),
				column: at.column + (isVertical ? 0 : step)
			};
			const anchor = event.shiftKey && !isRow ? (cellOf(selection.$anchor) ?? head) : head;
			return select(state.tr, CellSelection.of(state.doc, tablePos, anchor, head, isRow));
		}
		default:
			// A character typed on a row does nothing, as on selected blocks; on cells it replaces the first one's text
			return isRow && event.key.length === 1;
	}
}

// MARK: - Paste

/**
 * The cells of the copied `table` pasted from the caret's cell or the selected cells' first on, right and down, in
 * place of what those cells hold, with the rows and columns it needs added, and selected; `null` outside a table
 */
export function pasteCells(state: EditorState, copied: Node): Transaction | null {
	const { selection } = state;
	const at = cellAt(state);
	if (at == null) {
		return null;
	}
	const { tablePos } = at;
	const top = selection instanceof CellSelection ? selection.area.top : at.row;
	const left = selection instanceof CellSelection ? selection.area.left : at.column;
	const bottom = top + copied.childCount - 1;
	const right = left + (copied.firstChild?.childCount ?? 1) - 1;
	const tr = state.tr;
	for (let rows = at.table.childCount; rows <= bottom; rows++) {
		addRow(tr, tablePos, rows);
	}
	for (let columns = at.table.child(0).childCount; columns <= right; columns++) {
		addColumn(tr, tablePos, columns);
	}
	copied.forEach((row, _offset, r) => {
		row.forEach((cell, _cellOffset, c) => {
			const table = tr.doc.nodeAt(tablePos);
			const range = table != null ? cellRange(table, tablePos, top + r, left + c) : null;
			if (range != null) {
				tr.replaceWith(range.from, range.to, cell.content);
			}
		});
	});
	const pasted = CellSelection.of(
		tr.doc,
		tablePos,
		{ row: top, column: left },
		{ row: bottom, column: right }
	);
	return pasted != null ? tr.setSelection(pasted).scrollIntoView() : tr;
}
