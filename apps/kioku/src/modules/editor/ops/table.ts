import { keymap } from 'prosemirror-keymap';
import type { Node, ResolvedPos } from 'prosemirror-model';
import {
	Plugin,
	TextSelection,
	type Command,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { newLineKey, nodeType } from '../model/schema';
import { removeRange } from './blocks';
import { changedRanges } from './changed-ranges';

/*
 * Tables, cell by cell, as Notion's simple tables: a click puts the caret in a cell, Tab and Shift+Tab go to the next
 * and previous cell, the arrows move between rows, and Enter goes to the cell below, adding a row at the end.
 * Shift+Enter breaks the line in the cell, which the file writes as `<br>`, and Backspace and Delete never join two
 * cells. Cells selected whole are `cell-selection.ts`. Rows and columns are added and removed through the handles of
 * `view/table-view.ts`, which call the operations below.
 */

/** The table holding the caret's cell, and where the cell is in it */
export interface TCellAt {
	/** The position before the table node, inside its block */
	tablePos: number;
	table: Node;
	row: number;
	column: number;
}

export function cellAt(state: EditorState): TCellAt | null {
	return cellOf(state.selection.$head);
}

/** The cell holding a position, `null` outside a table */
export function cellOf($pos: ResolvedPos): TCellAt | null {
	for (let depth = $pos.depth; depth >= 3; depth--) {
		if ($pos.node(depth).type.name === 'table_cell') {
			return {
				tablePos: $pos.before(depth - 2),
				table: $pos.node(depth - 2),
				row: $pos.index(depth - 2),
				column: $pos.index(depth - 1)
			};
		}
	}
	return null;
}

/** The positions inside a cell, at the start and the end of its text */
export function cellRange(
	table: Node,
	tablePos: number,
	row: number,
	column: number
): { from: number; to: number } | null {
	if (row < 0 || row >= table.childCount) {
		return null;
	}
	let pos = tablePos + 1;
	for (let i = 0; i < row; i++) {
		pos += table.child(i).nodeSize;
	}
	const rowNode = table.child(row);
	if (column < 0 || column >= rowNode.childCount) {
		return null;
	}
	pos += 1;
	for (let i = 0; i < column; i++) {
		pos += rowNode.child(i).nodeSize;
	}
	const cell = rowNode.child(column);
	return { from: pos + 1, to: pos + 1 + cell.content.size };
}

/** A new table of empty cells, the header row first, every column without an alignment */
export function newTable(columns: number, rows: number): Node {
	const row = (): Node => emptyRow(columns);
	return nodeType('table').create(
		{ align: Array.from({ length: columns }, () => 'none') },
		Array.from({ length: Math.max(rows, 1) }, row)
	);
}

function emptyRow(columns: number): Node {
	return nodeType('table_row').create(
		null,
		Array.from({ length: columns }, () => emptyCell())
	);
}

function emptyCell(): Node {
	return nodeType('table_cell').create({ key: newLineKey() });
}

function columnsOf(table: Node): number {
	return table.firstChild?.childCount ?? 0;
}

// MARK: - Rows and columns

/** Adds an empty row before row `at`, or at the end for the row count; returns the transaction with the caret in it */
export function addRow(tr: Transaction, tablePos: number, at: number, column = 0): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	if (table?.type.name !== 'table') {
		return tr;
	}
	let pos = tablePos + 1;
	for (let i = 0; i < Math.min(at, table.childCount); i++) {
		pos += table.child(i).nodeSize;
	}
	tr.insert(pos, emptyRow(columnsOf(table)));
	return caretInto(tr, tablePos, Math.min(at, table.childCount), column, 'end');
}

/** Adds an empty column before column `at`, or at the end for the column count, with no alignment */
export function addColumn(tr: Transaction, tablePos: number, at: number, row = 0): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	if (table?.type.name !== 'table') {
		return tr;
	}
	const columns = columnsOf(table);
	const index = Math.min(at, columns);
	// From the last row up, so the positions of the rows above stay
	for (let r = table.childCount - 1; r >= 0; r--) {
		const range = cellRange(table, tablePos, r, Math.min(index, columns - 1));
		if (range == null) {
			continue;
		}
		const pos = index >= columns ? range.to + 1 : range.from - 1;
		tr.insert(pos, emptyCell());
	}
	const align = [...(table.attrs['align'] as string[])];
	align.splice(index, 0, 'none');
	tr.setNodeMarkup(tablePos, undefined, { align });
	return caretInto(tr, tablePos, row, index, 'end');
}

/** Removes row `at`; the last row removes the table */
export function removeRow(tr: Transaction, tablePos: number, at: number): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	if (table?.type.name !== 'table' || at >= table.childCount) {
		return tr;
	}
	if (table.childCount === 1) {
		return removeTable(tr, tablePos);
	}
	const range = cellRange(table, tablePos, at, 0);
	if (range == null) {
		return tr;
	}
	const rowPos = range.from - 2;
	tr.delete(rowPos, rowPos + table.child(at).nodeSize);
	return caretInto(tr, tablePos, Math.min(at, table.childCount - 2), 0, 'end');
}

/** Removes column `at` from every row; the last column removes the table */
export function removeColumn(tr: Transaction, tablePos: number, at: number): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	const columns = table != null ? columnsOf(table) : 0;
	if (table?.type.name !== 'table' || at >= columns) {
		return tr;
	}
	if (columns === 1) {
		return removeTable(tr, tablePos);
	}
	for (let r = table.childCount - 1; r >= 0; r--) {
		const range = cellRange(table, tablePos, r, at);
		if (range != null) {
			tr.delete(range.from - 1, range.to + 1);
		}
	}
	const align = [...(table.attrs['align'] as string[])];
	align.splice(at, 1);
	tr.setNodeMarkup(tablePos, undefined, { align });
	return caretInto(tr, tablePos, 0, Math.min(at, columns - 2), 'end');
}

/** Adds a copy of row `at` below it, its cells as new lines, with the caret in the copy's cell `column` */
export function duplicateRow(
	tr: Transaction,
	tablePos: number,
	at: number,
	column = 0
): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	const range = table?.type.name === 'table' ? cellRange(table, tablePos, at, 0) : null;
	if (table == null || range == null) {
		return tr;
	}
	const row = table.child(at);
	const copy = row.type.create(
		row.attrs,
		copiedCells(row, () => true)
	);
	tr.insert(range.from - 2 + row.nodeSize, copy);
	return caretInto(tr, tablePos, at + 1, column, 'end');
}

/** Adds a copy of column `at` right of it, with its alignment, and the caret in the copy's cell of `row` */
export function duplicateColumn(
	tr: Transaction,
	tablePos: number,
	at: number,
	row = 0
): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	if (table?.type.name !== 'table' || at >= columnsOf(table)) {
		return tr;
	}
	// From the last row up, so the positions of the rows above stay
	for (let r = table.childCount - 1; r >= 0; r--) {
		const range = cellRange(table, tablePos, r, at);
		const cell = table.child(r).maybeChild(at);
		if (range != null && cell != null) {
			tr.insert(range.to + 1, copiedCell(cell));
		}
	}
	const align = [...(table.attrs['align'] as string[])];
	align.splice(at + 1, 0, align[at] ?? 'none');
	tr.setNodeMarkup(tablePos, undefined, { align });
	return caretInto(tr, tablePos, row, at + 1, 'end');
}

/** Empties every cell of row `at`, Notion's Clear contents, with the caret in its cell `column` */
export function clearRow(tr: Transaction, tablePos: number, at: number, column = 0): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	if (table?.type.name !== 'table' || at >= table.childCount) {
		return tr;
	}
	const columns = table.child(at).childCount;
	for (let c = columns - 1; c >= 0; c--) {
		const range = cellRange(table, tablePos, at, c);
		if (range != null && range.from < range.to) {
			tr.delete(range.from, range.to);
		}
	}
	return caretInto(tr, tablePos, at, Math.min(column, columns - 1), 'start');
}

/** Empties every cell of column `at`, Notion's Clear contents, with the caret in its cell of `row` */
export function clearColumn(tr: Transaction, tablePos: number, at: number, row = 0): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	if (table?.type.name !== 'table' || at >= columnsOf(table)) {
		return tr;
	}
	for (let r = table.childCount - 1; r >= 0; r--) {
		const range = cellRange(table, tablePos, r, at);
		if (range != null && range.from < range.to) {
			tr.delete(range.from, range.to);
		}
	}
	return caretInto(tr, tablePos, Math.min(row, table.childCount - 1), at, 'start');
}

/** The cells of `row` that `keep` takes, copied as new lines, so each keeps its own identity */
function copiedCells(row: Node, keep: (index: number) => boolean): Node[] {
	const cells: Node[] = [];
	row.forEach((cell, _offset, index) => {
		if (keep(index)) {
			cells.push(copiedCell(cell));
		}
	});
	return cells;
}

/** A copy of a cell as a new line, so it keeps its own identity */
export function copiedCell(cell: Node): Node {
	return cell.type.create({ ...cell.attrs, key: newLineKey() }, cell.content, cell.marks);
}

/** Sets a column's alignment, `none`, `left`, `center` or `right` */
export function alignColumn(
	tr: Transaction,
	tablePos: number,
	column: number,
	value: string
): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	if (table?.type.name !== 'table') {
		return tr;
	}
	const align = [...(table.attrs['align'] as string[])];
	align[column] = value;
	return tr.setNodeMarkup(tablePos, undefined, { align });
}

function removeTable(tr: Transaction, tablePos: number): Transaction {
	const $table = tr.doc.resolve(tablePos);
	const blockPos = $table.before($table.depth);
	const block = $table.parent;
	removeRange(tr, { from: blockPos, to: blockPos + block.nodeSize });
	return tr;
}

/** Puts the caret at the start or end of a cell of the table at `tablePos` in `tr`'s document */
function caretInto(
	tr: Transaction,
	tablePos: number,
	row: number,
	column: number,
	side: 'start' | 'end'
): Transaction {
	const table = tr.doc.nodeAt(tablePos);
	const range = table != null ? cellRange(table, tablePos, row, column) : null;
	if (range == null) {
		return tr;
	}
	return tr
		.setSelection(TextSelection.create(tr.doc, side === 'start' ? range.from : range.to))
		.scrollIntoView();
}

// MARK: - Keys

/** The keys in table cells, ahead of the editor's own */
export function tableKeysPlugin(): Plugin[] {
	return [
		keymap({
			'Tab': nextCell(1),
			'Shift-Tab': nextCell(-1),
			'Enter': cellBelow,
			'Shift-Enter': cellBreak,
			'Mod-Enter': inCell(() => true),
			'ArrowUp': verticalCell(-1),
			'ArrowDown': verticalCell(1),
			'Backspace': cellDelete(-1),
			'Delete': cellDelete(1)
		}),
		new Plugin({
			// A cut or drop across cells can leave a row short or long; every row has the header's number of cells
			appendTransaction: (transactions, _before, state) =>
				evenRows(state, changedRanges(transactions))
		})
	];
}

// MARK: - Even rows

/**
 * Gives the rows of the tables in `ranges` as many cells as their table has columns, `null` when all have: a shorter
 * row gets empty cells at its end, and a longer one, as when tables are joined, its last cells in one
 */
function evenRows(state: EditorState, ranges: readonly [number, number][]): Transaction | null {
	const rows = new Map<number, { row: Node; columns: number }>();
	const size = state.doc.content.size;
	for (const [from, to] of ranges) {
		state.doc.nodesBetween(Math.max(0, from), Math.min(size, to), (node, pos) => {
			if (node.type.name !== 'table') {
				return node.type.name === 'block' || node.type.name === 'group';
			}
			const columns = (node.attrs['align'] as string[]).length;
			node.forEach((row, offset) => {
				if (row.childCount !== columns) {
					rows.set(pos + 1 + offset, { row, columns });
				}
			});
			return false;
		});
	}
	if (rows.size === 0) {
		return null;
	}
	const tr = state.tr;
	for (const [pos, { row, columns }] of [...rows].sort((a, b) => b[0] - a[0])) {
		const end = pos + row.nodeSize - 1;
		if (row.childCount < columns) {
			tr.insert(
				end,
				Array.from({ length: columns - row.childCount }, () => emptyCell())
			);
			continue;
		}
		// Between two cells, from the last back to the one that is to hold them all
		let between = end;
		for (let index = row.childCount - 1; index >= columns; index--) {
			between -= row.child(index).nodeSize;
			const isSpaced = row.child(index).childCount > 0 && row.child(index - 1).childCount > 0;
			tr.join(between);
			if (isSpaced) {
				tr.insertText(' ', between - 1);
			}
		}
	}
	return tr;
}

function inCell(run: Command): Command {
	return (state, dispatch, view) => (cellAt(state) != null ? run(state, dispatch, view) : false);
}

/** Tab: the next cell, the first of the next row after a row's last, and a new row after the table's last cell */
function nextCell(direction: 1 | -1): Command {
	return (state, dispatch) => {
		const at = cellAt(state);
		if (at == null) {
			return false;
		}
		const columns = columnsOf(at.table);
		const index = at.row * columns + at.column + direction;
		if (index < 0) {
			return true;
		}
		const tr = state.tr;
		if (index >= at.table.childCount * columns) {
			dispatch?.(addRow(tr, at.tablePos, at.table.childCount, 0));
			return true;
		}
		dispatch?.(caretInto(tr, at.tablePos, Math.floor(index / columns), index % columns, 'end'));
		return true;
	};
}

/** Enter: the cell below, in a new row at the end of the table */
const cellBelow: Command = (state, dispatch) => {
	const at = cellAt(state);
	if (at == null) {
		return false;
	}
	const tr = state.tr;
	if (!tr.selection.empty) {
		tr.deleteSelection();
		// What was deleted beyond the cell may have held other rows
		if (!state.selection.$from.sameParent(state.selection.$to)) {
			dispatch?.(tr.scrollIntoView());
			return true;
		}
	}
	if (at.row + 1 >= at.table.childCount) {
		dispatch?.(addRow(tr, at.tablePos, at.table.childCount, at.column));
	} else {
		dispatch?.(caretInto(tr, at.tablePos, at.row + 1, at.column, 'end'));
	}
	return true;
};

/** Shift+Enter: a line break in the cell, as Notion's */
const cellBreak: Command = (state, dispatch) => {
	if (cellAt(state) == null) {
		return false;
	}
	dispatch?.(state.tr.replaceSelectionWith(nodeType('hard_break').create()).scrollIntoView());
	return true;
};

/** Up and Down from a cell's first or last visual line: the cell above or below; off the table's edge, the editor's own */
function verticalCell(direction: 1 | -1): Command {
	return (state, dispatch, view?: EditorView) => {
		const at = cellAt(state);
		if (at == null || !state.selection.empty) {
			return false;
		}
		if (view != null && !view.endOfTextblock(direction === 1 ? 'down' : 'up')) {
			return false;
		}
		const row = at.row + direction;
		if (row < 0 || row >= at.table.childCount) {
			return false;
		}
		dispatch?.(caretInto(state.tr, at.tablePos, row, at.column, 'end'));
		return true;
	};
}

/** Backspace at a cell's start and Delete at its end do nothing */
function cellDelete(direction: 1 | -1): Command {
	return (state) => {
		const { from, empty } = state.selection;
		const at = cellAt(state);
		if (at == null || !empty) {
			return false;
		}
		const range = cellRange(at.table, at.tablePos, at.row, at.column);
		return range != null && (direction === -1 ? from === range.from : from === range.to);
	};
}
