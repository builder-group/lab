import { keymap } from 'prosemirror-keymap';
import type { Node } from 'prosemirror-model';
import {
	Plugin,
	PluginKey,
	TextSelection,
	type Command,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { PLACED } from '../model/page-source';
import { newLineKey, nodeType } from '../model/schema';
import { removeRange } from './blocks';

/*
 * Tables, cell by cell, as Notion's simple tables: a click puts the caret in a cell, Tab and Shift+Tab go to the next
 * and previous cell, the arrows move between rows, and Enter goes to the cell below, adding a row at the end.
 * Shift+Enter breaks the line in the cell, which the file writes as `<br>`, and Backspace and Delete never join two
 * cells. Escape selects
 * the caret's cell and then its row, as Notion's does, and the block chrome selects the table after that. Rows and
 * columns are added and removed through the handles of `view/table-view.ts`, which call the operations below.
 */

/** The table holding the caret's cell, and where the cell is in it */
export interface TCellAt {
	/** The position before the table node, inside its block */
	tablePos: number;
	table: Node;
	row: number;
	column: number;
}

export function cellAt(state: EditorState, pos = state.selection.head): TCellAt | null {
	const $pos = state.doc.resolve(pos);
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

function copiedCell(cell: Node): Node {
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
		new Plugin<TCellSelection | null>({
			key: CELL_SELECTION,
			state: {
				init: () => null,
				apply: (tr, selected) => {
					const meta = tr.getMeta(CELL_SELECTION) as TCellSelection | null | undefined;
					if (meta !== undefined) {
						return meta;
					}
					if (selected != null && tr.getMeta(PLACED) != null) {
						return { ...selected, tablePos: tr.mapping.map(selected.tablePos) };
					}
					return tr.docChanged || tr.selectionSet ? null : selected;
				}
			},
			props: {
				decorations: cellSelectionDecorations,
				attributes: (state): Record<string, string> =>
					cellSelection(state) != null ? { class: 'kk-has-cell-selection' } : {}
			}
		}),
		new Plugin({
			props: {
				// Typing over a selection across cells clears those cells' text and types into the first
				handleTextInput: (view, from, to, text) => {
					if (!isAcrossCells(view.state, from, to)) {
						return false;
					}
					const tr = clearCells(view.state.tr, from, to);
					view.dispatch(tr.insertText(text, tr.selection.from));
					return true;
				}
			},
			// A cut or drop across cells can leave a row short; it gets empty cells back, so every row has the header's
			appendTransaction: (transactions, _before, state) =>
				fillRows(state, changedRanges(transactions))
		})
	];
}

// MARK: - Cell selection

/** A cell or a row selected with Escape; the caret stays hidden at the end of the cell */
export interface TCellSelection {
	/** The position before the table node, inside its block */
	tablePos: number;
	row: number;
	column: number;
	isRow: boolean;
}

const CELL_SELECTION = new PluginKey<TCellSelection | null>('kioku-cell-selection');

export function cellSelection(state: EditorState): TCellSelection | null {
	return CELL_SELECTION.getState(state) ?? null;
}

/** Selects a cell or a row, with the caret hidden at the end of the cell */
function selectCell(tr: Transaction, selected: TCellSelection): Transaction {
	return caretInto(tr, selected.tablePos, selected.row, selected.column, 'end').setMeta(
		CELL_SELECTION,
		selected
	);
}

/**
 * A selected cell or row, else the cell that holds the caret, `kk-cell-caret`, which table.css rings lightly while
 * the editor has focus, as Notion's simple table frames the cell being edited
 */
function cellSelectionDecorations(state: EditorState): DecorationSet | null {
	const selected = cellSelection(state);
	if (selected == null) {
		return caretCellDecorations(state);
	}
	const table = state.doc.nodeAt(selected.tablePos);
	const range =
		table != null ? cellRange(table, selected.tablePos, selected.row, selected.column) : null;
	if (table == null || range == null) {
		return null;
	}
	if (selected.isRow) {
		const rowPos = range.from - 1 - offsetInRow(table.child(selected.row), selected.column) - 1;
		const rowEnd = rowPos + table.child(selected.row).nodeSize;
		return DecorationSet.create(state.doc, [
			Decoration.node(rowPos, rowEnd, { class: 'kk-row-selected' })
		]);
	}
	return DecorationSet.create(state.doc, [
		Decoration.node(range.from - 1, range.to + 1, { class: 'kk-cell-selected' })
	]);
}

/** The caret's cell, while the selection is inside one cell */
function caretCellDecorations(state: EditorState): DecorationSet | null {
	const { from, to } = state.selection;
	const at = cellAt(state);
	if (at == null || isAcrossCells(state, from, to)) {
		return null;
	}
	const range = cellRange(at.table, at.tablePos, at.row, at.column);
	if (range == null) {
		return null;
	}
	return DecorationSet.create(state.doc, [
		Decoration.node(range.from - 1, range.to + 1, { class: 'kk-cell-caret' })
	]);
}

function offsetInRow(row: Node, column: number): number {
	let offset = 0;
	for (let i = 0; i < column; i++) {
		offset += row.child(i).nodeSize;
	}
	return offset;
}

/**
 * Keys on a selected cell or row, as Notion's simple tables have them, and Escape in a cell; `true` when they were
 * the table's. On a cell: Escape selects its row, Enter edits it with the caret at its end, Backspace and Delete
 * clear it, the arrows select the cell beside it, and typing replaces its text. On a row: Escape lets the block chrome
 * select the table, Backspace and Delete remove the row, and ↑ and ↓ select the row beside it.
 */
export function cellSelectionKey(view: EditorView, event: KeyboardEvent): boolean {
	const { state } = view;
	const selected = cellSelection(state);
	const isMod = event.metaKey || event.ctrlKey || event.altKey;
	if (selected == null) {
		const at = cellAt(state);
		const { from, to } = state.selection;
		const isEscape = event.key === 'Escape' && !isMod && !event.shiftKey;
		if (!isEscape || at == null || isAcrossCells(state, from, to)) {
			return false;
		}
		view.dispatch(selectCell(state.tr, { ...at, isRow: false }));
		return true;
	}
	const table = state.doc.nodeAt(selected.tablePos);
	const range =
		table != null ? cellRange(table, selected.tablePos, selected.row, selected.column) : null;
	if (table == null || range == null || isMod) {
		return false;
	}
	const tr = state.tr;
	switch (event.key) {
		case 'Escape':
			if (!selected.isRow) {
				view.dispatch(selectCell(tr, { ...selected, isRow: true }));
				return true;
			}
			view.dispatch(tr.setMeta(CELL_SELECTION, null));
			return false;
		case 'Enter':
			if (!selected.isRow && !event.shiftKey) {
				view.dispatch(tr.setMeta(CELL_SELECTION, null));
			}
			return true;
		case 'Backspace':
		case 'Delete':
			if (selected.isRow) {
				view.dispatch(removeRow(tr, selected.tablePos, selected.row).scrollIntoView());
				return true;
			}
			view.dispatch(selectCell(tr.delete(range.from, range.to), selected));
			return true;
		case 'ArrowUp':
		case 'ArrowDown':
		case 'ArrowLeft':
		case 'ArrowRight': {
			const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
			const isVertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
			if (selected.isRow && !isVertical) {
				return true;
			}
			const row = isVertical ? selected.row + step : selected.row;
			const column = isVertical ? selected.column : selected.column + step;
			if (cellRange(table, selected.tablePos, row, column) != null) {
				view.dispatch(selectCell(tr, { ...selected, row, column }));
			}
			return true;
		}
		default:
			// A character typed on a cell replaces its text; one on a row does nothing, as on selected blocks
			if (event.key.length !== 1) {
				return false;
			}
			if (!selected.isRow) {
				view.dispatch(
					tr
						.delete(range.from, range.to)
						.setSelection(TextSelection.create(tr.doc, range.from))
						.setMeta(CELL_SELECTION, null)
				);
				return false;
			}
			return true;
	}
}

/**
 * Gives rows of the tables in `ranges` that are shorter than their table's alignments empty cells at their end,
 * `null` when none is short
 */
function fillRows(state: EditorState, ranges: readonly [number, number][]): Transaction | null {
	const fills = new Map<number, number>();
	const size = state.doc.content.size;
	for (const [from, to] of ranges) {
		state.doc.nodesBetween(Math.max(0, from), Math.min(size, to), (node, pos) => {
			if (node.type.name !== 'table') {
				return node.type.name === 'block' || node.type.name === 'group';
			}
			const columns = (node.attrs['align'] as string[]).length;
			node.forEach((row, offset) => {
				if (row.childCount < columns) {
					fills.set(pos + 1 + offset + row.nodeSize - 1, columns - row.childCount);
				}
			});
			return false;
		});
	}
	if (fills.size === 0) {
		return null;
	}
	const tr = state.tr;
	for (const [pos, count] of [...fills].sort((a, b) => b[0] - a[0])) {
		tr.insert(
			pos,
			Array.from({ length: count }, () => emptyCell())
		);
	}
	return tr;
}

/** What the transactions changed, as ranges of the last one's document */
function changedRanges(transactions: readonly Transaction[]): [number, number][] {
	const ranges: [number, number][] = [];
	transactions.forEach((tr, index) => {
		const later = transactions.slice(index + 1);
		tr.mapping.maps.forEach((map, step) => {
			const rest = tr.mapping.slice(step + 1);
			map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
				let from = rest.map(newStart, -1);
				let to = rest.map(newEnd, 1);
				for (const next of later) {
					from = next.mapping.map(from, -1);
					to = next.mapping.map(to, 1);
				}
				ranges.push([from, to]);
			});
		});
	});
	return ranges;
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
	}
	if (at.row + 1 >= at.table.childCount) {
		dispatch?.(addRow(tr, at.tablePos, at.table.childCount, at.column));
	} else {
		dispatch?.(caretInto(tr, at.tablePos, at.row + 1, at.column, 'end'));
	}
	return true;
};

/** Shift+Enter: a line break in the cell, as Notion's; over a selection across cells, it clears their text first */
const cellBreak: Command = (state, dispatch) => {
	if (cellAt(state) == null) {
		return false;
	}
	const { from, to } = state.selection;
	const tr = isAcrossCells(state, from, to) ? clearCells(state.tr, from, to) : state.tr;
	dispatch?.(tr.replaceSelectionWith(nodeType('hard_break').create()).scrollIntoView());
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

/** Backspace at a cell's start and Delete at its end do nothing; across cells they clear the selected text */
function cellDelete(direction: 1 | -1): Command {
	return (state, dispatch) => {
		const { from, to, empty } = state.selection;
		if (isAcrossCells(state, from, to)) {
			dispatch?.(clearCells(state.tr, from, to));
			return true;
		}
		const at = cellAt(state);
		if (at == null || !empty) {
			return false;
		}
		const range = cellRange(at.table, at.tablePos, at.row, at.column);
		return range != null && (direction === -1 ? from === range.from : from === range.to);
	};
}

/** Whether a range starts and ends in different cells of one table */
function isAcrossCells(state: EditorState, from: number, to: number): boolean {
	if (from === to) {
		return false;
	}
	const start = cellAt(state, from);
	const end = cellAt(state, to);
	return (
		start != null &&
		end != null &&
		start.tablePos === end.tablePos &&
		(start.row !== end.row || start.column !== end.column)
	);
}

/** Deletes the text of a range across cells, leaving every cell in place, with the caret where it started */
function clearCells(tr: Transaction, from: number, to: number): Transaction {
	const cuts: { from: number; to: number }[] = [];
	tr.doc.nodesBetween(from, to, (node, pos) => {
		if (node.type.name !== 'table_cell') {
			return true;
		}
		const start = Math.max(from, pos + 1);
		const end = Math.min(to, pos + 1 + node.content.size);
		if (start < end) {
			cuts.push({ from: start, to: end });
		}
		return false;
	});
	for (const cut of cuts.reverse()) {
		tr.delete(cut.from, cut.to);
	}
	return tr.setSelection(TextSelection.create(tr.doc, from));
}
