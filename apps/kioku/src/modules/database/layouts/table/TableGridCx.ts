import { createState } from 'feature-state';
import type { Row, RowGroup, RowPage } from '@/environment';
import type { TProperty } from '../../database';
import { isEditable, isTextType } from '../../properties/PropertyField';
import {
	groupKeyAt,
	groupSpanAt,
	rowAt,
	rowIndex,
	rowsAt,
	type TRowItem
} from '../../rows/row-window';
import type { TNewRowCells } from '../../rows/rows';
import { cellText, fromTsv, pastedValue, toHtmlTable, toTsv } from './cell-clipboard';

/**
 * A table's cells as Notion's grid: a cursor on one cell, a range spanned from it with Shift, the cell being edited,
 * and the rows ticked in the gutter. It decides what each key, click, copy, paste, clear and fill does to them;
 * `TableView` draws the grid, hands it the keys and pointer, and gives it the rows and columns each render through
 * `sync`.
 */
export class TableGridCx {
	/** The cell the keys act on, the range's first corner */
	readonly $cursor = createState<TCell | null>(null);
	/** The range's other corner, `null` for the cursor's cell alone */
	readonly $rangeEnd = createState<TCell | null>(null);
	readonly $editing = createState<TEditing | null>(null);

	private input: TTableGridInput = EMPTY_INPUT;
	// The lines of `input.items` holding rows, which the keys move between
	private lines: number[] = [];
	// What the person did last, when it ends editing, see `takeEnding`
	private ending: TEnding | null = null;
	// The cell the keys were on as focus left the grid, which they come back to, see `focus`
	private left: TCell | null = null;
	// The row ticked last, which a Shift-click ticks every row from
	private tickedLast: string | null = null;
	// The cell of a new row's name just typed, as `$cursor` holds it, see `noteNamed`
	private named: TCell | null = null;
	// The key that starts the name of the row about to show, see `startNaming`
	private firstKey: string | null = null;
	// The cursor's place among the rows while it was among them last, where the keys go on once it is gone
	private place = 0;
	// The range a fill handle's drag started from, and the cells it spans so far
	private fill: { source: TArea; target: TArea } | null = null;

	private host: TTableGridHost = NO_HOST;

	/** Gives the grid the focus and the clipboard it acts through, until the returned call */
	mount(host: TTableGridHost): () => void {
		this.host = host;
		return () => {
			if (this.host === host) {
				this.host = NO_HOST;
			}
		};
	}

	/** Takes the rows, columns and selection the table renders, and where changes go */
	sync(input: TTableGridInput): void {
		if (input.page !== this.input.page) {
			const cursor = this.$cursor.get();
			const at = cursor == null ? -1 : this.lines.indexOf(this.lineOf(cursor.path, cursor.group));
			this.place = at < 0 ? this.place : at;
		}
		if (input.items !== this.input.items) {
			this.lines = input.items.flatMap((item, i) => (item.kind === 'row' ? [i] : []));
		}
		this.input = input;
	}

	/** The lines holding rows, top to bottom */
	get rowLines(): readonly number[] {
		return this.lines;
	}

	/**
	 * The line showing the row at `path`, `-1` when the fetched rows don't hold it. Either can be a path the row had
	 * before a rename: rows show at theirs until they are read again, and a cell stays at the one it was selected at.
	 * A row in several groups shows on a line in each, of which it is the one in `group`, else the first.
	 */
	lineOf(path: string, group: string | null = null): number {
		const { page, items, latestPath } = this.input;
		const now = latestPath(path);
		const row = page.rows.find((each) => latestPath(each.path) === now);
		const index = row == null ? -1 : rowIndex(page, row.path, group);
		return index < 0 ? -1 : items.findIndex((item) => item.kind === 'row' && item.index === index);
	}

	/** The cell of `column` on `line`, `null` when it isn't a fetched row's line */
	cellOn(line: number, column: number): TCell | null {
		const row = this.rowOfLine(line);
		const group = this.groupOfLine(line);
		return row == null ? null : { path: row.path, column, ...(group == null ? {} : { group }) };
	}

	/** The key of the group the row on `line` is listed in there, `null` without grouping */
	groupOfLine(line: number): string | null {
		const item = this.input.items[line];
		return item?.kind === 'row' ? groupKeyAt(this.input.page.groups, item.index) : null;
	}

	/** The row on `line`, when it is a row's line and fetched */
	rowOfLine(line: number): Row | undefined {
		const item = this.input.items[line];
		return item?.kind === 'row' ? rowAt(this.input.page, item.index) : undefined;
	}

	/** The range as row lines and columns, or the cursor's cell alone; `null` without a cursor on a fetched row */
	area(): TArea | null {
		const cursor = this.$cursor.get();
		if (cursor == null) {
			return null;
		}
		const end = this.$rangeEnd.get() ?? cursor;
		const at = this.lines.indexOf(this.lineOf(cursor.path, cursor.group));
		const to = this.lines.indexOf(this.lineOf(end.path, end.group));
		if (at < 0 || to < 0) {
			return null;
		}
		return {
			top: Math.min(at, to),
			bottom: Math.max(at, to),
			left: Math.min(cursor.column, end.column),
			right: Math.max(cursor.column, end.column)
		};
	}

	/** Whether a range of more than one cell is spanned */
	isRange(): boolean {
		const area = this.area();
		return (
			area != null &&
			(area.top !== area.bottom || area.left !== area.right) &&
			this.$rangeEnd.get() != null
		);
	}

	/** The cells the fill handle shows on: the selected cell or range, unless it holds the title or a cell edits */
	fillCorner(): TArea | null {
		const area = this.area();
		const isShown =
			!this.input.isReadOnly &&
			area != null &&
			area.left > 0 &&
			this.$editing.get() == null &&
			!this.input.selected.size;
		return isShown ? area : null;
	}

	/** A click on a cell, Shift-click spanning a range from the cursor instead */
	select(cell: TCell, isExtending: boolean): void {
		if (isExtending && this.$cursor.get() != null) {
			this.$rangeEnd.set(cell);
			return;
		}
		this.$cursor.set(cell);
		this.$rangeEnd.set(null);
		if (this.input.selected.size > 0) {
			this.input.onSelectRows(new Set());
		}
	}

	/** Edits `cell`, its text replaced by `initialText` when a key started it; a checkbox ticks instead */
	startEditing(cell: TCell, initialText: string | null): void {
		const property = this.propertyAt(cell.column);
		const row = this.rowOfLine(this.lineOf(cell.path, cell.group));
		this.$cursor.set(cell);
		if (this.input.isReadOnly) {
			return;
		}
		if (property?.type === 'checkbox' && row != null && isEditable(property)) {
			this.input.onSetValue(row, property.name, row.properties[property.name] !== true);
			return;
		}
		// A rollup's cell opens its setup where the table can change the database, as Notion's does
		const opensSetup = property?.type === 'rollup' && this.input.canSetUp === true;
		if (property == null || isEditable(property) || opensSetup) {
			this.$editing.set({ ...cell, initialText: opensSetup ? null : initialText });
		}
	}

	stopEditing(): void {
		this.$editing.set(null);
	}

	/**
	 * The name of the row just added at `path` is typed, so typing on with its cell selected names the next row rather
	 * than this one again, until the keys go elsewhere
	 */
	noteNamed(path: string): void {
		const { latestPath } = this.input;
		const cursor = this.$cursor.get();
		const isOnIt = cursor?.column === 0 && latestPath(cursor.path) === latestPath(path);
		this.named = isOnIt ? cursor : null;
	}

	/** Takes the keys into the name of the row just added at `path`, after the one that added it */
	startNaming(path: string): void {
		const name = { path, column: 0 };
		this.select(name, false);
		this.startEditing(name, this.firstKey);
		this.firstKey = null;
	}

	/** Adds a row below the cursor's, in its group, as Notion's ⇧Enter does, its name starting with `firstKey` */
	addBelow(firstKey: string | null = null): void {
		const cursor = this.$cursor.get();
		const line = cursor == null ? -1 : this.lineOf(cursor.path, cursor.group);
		const row = this.rowOfLine(line);
		if (row == null || this.input.isReadOnly) {
			return;
		}
		const { page, items } = this.input;
		const span = groupSpanAt(page.groups, rowIndex(page, row.path, cursor?.group));
		// The last row's goes last, as "New page" adds one, so the view keeps no order for it
		const isLast = items[line + 1]?.kind !== 'row';
		this.firstKey = firstKey;
		this.input.onAddRow(span?.group, span?.sub, isLast ? null : row.path);
	}

	/** Notes a key pressed in the grid, also in a cell's editor, before the editor acts on it */
	noteKey({ key, shiftKey }: TEndingKey): void {
		this.ending = ['Enter', 'Escape', 'Tab'].includes(key) ? { key, shiftKey } : null;
	}

	/** Notes a press, in the table, its cells' popups included, or outside it */
	notePress(isInTable: boolean): void {
		this.ending = isInTable ? null : 'outside';
	}

	/**
	 * What the editing that ends now ended by: Enter, Escape or Tab, so the grid takes the keys back at once, or a press
	 * `outside` the table on a text being typed, which leaves it; `null` for a press elsewhere in it, and one outside
	 * that only closes a cell's picker. Asking forgets it.
	 */
	takeEnding(): TEnding | null {
		const { ending } = this;
		this.ending = null;
		const editing = this.$editing.get();
		const property = editing == null ? null : this.propertyAt(editing.column);
		const isPicker = property != null && !isTextType(property.type);
		return ending === 'outside' && isPicker ? null : ending;
	}

	/** Goes on to the next cell, or back to the one before, as Tab and ⇧Tab do */
	moveOn(isBack: boolean): void {
		this.move({ key: 'Tab', shiftKey: isBack }, 0, isBack ? -1 : 1);
	}

	/** The grid lost focus to something outside it: the cursor goes, unless a cell's editor took the focus */
	blur(): void {
		if (this.$editing.get() == null) {
			this.left = this.$cursor.get() ?? this.left;
			this.$cursor.set(null);
		}
	}

	/** The grid got focus: the cursor is back on the cell it was on as focus left, such as for a menu that closed */
	focus(): void {
		if (this.$cursor.get() == null) {
			this.$cursor.set(this.left);
		}
		this.left = null;
	}

	/** A press in the grid chooses its own cell, so the one focus left from is forgotten */
	forgetPlace(): void {
		this.left = null;
	}

	/** Rows are moved to Trash: the keys stay in the table, on the next row that stays, or the one before */
	goOnPast(paths: readonly string[]): void {
		const { latestPath } = this.input;
		const gone = new Set(paths.map(latestPath));
		const isGone = (line: number): boolean => {
			const row = this.rowOfLine(line);
			return row != null && gone.has(latestPath(row.path));
		};
		const last = this.lines.findLastIndex(isGone);
		const stays = (line: number): boolean => this.rowOfLine(line) != null && !isGone(line);
		const next =
			this.lines.slice(last + 1).find(stays) ??
			this.lines.slice(0, Math.max(last, 0)).findLast(stays);
		const { column } = this.$cursor.get() ?? this.left ?? { column: 0 };
		this.$rangeEnd.set(null);
		this.$cursor.set(next == null ? null : this.cellOn(next, column));
	}

	/**
	 * A key pressed on the grid itself, not in an editor: arrows and Tab move, Shift with an arrow spans a range, Enter
	 * and typing edit, ⇧Enter adds a row below, Space ticks a checkbox or opens a picker, Backspace clears, ⌘C copies and ⌘V pastes, and Escape turns a range
	 * into its rows selected, then lets go of them. Returns whether the browser's own action is prevented.
	 */
	key(event: TGridKey): boolean {
		if (this.$editing.get() != null || !this.lines.length) {
			return false;
		}
		const cursor = this.$cursor.get();
		const { selected } = this.input;
		const isOnRow = cursor != null && this.lineOf(cursor.path, cursor.group) >= 0;
		const property = cursor == null ? null : this.propertyAt(cursor.column);
		const isCommand = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
		if (isCommand && event.code === 'KeyC' && (cursor != null || selected.size > 0)) {
			this.copy();
			return true;
		}
		// The paste lands in the host's hidden field, whose paste event the grid reads
		if (isCommand && event.code === 'KeyV' && cursor != null) {
			this.host.focusPaste();
			return false;
		}
		// ⌘Enter opens the selected cell's row, as Notion's does, where Enter edits the cell
		if (isCommand && event.key === 'Enter' && cursor != null && isOnRow) {
			this.input.onOpen(cursor.path);
			return true;
		}
		if (event.key === 'Backspace' || event.key === 'Delete') {
			// Never the browser's Back, and on selected rows the selection bar's Move to Trash
			if (selected.size > 0) {
				this.trashSelected();
			} else if (cursor != null) {
				this.clear();
			}
			return true;
		}
		switch (event.key) {
			case 'ArrowUp':
				return this.move(event, -1, 0);
			case 'ArrowDown':
				return this.move(event, 1, 0);
			case 'ArrowLeft':
				return this.move(event, 0, -1);
			case 'ArrowRight':
				return this.move(event, 0, 1);
			case 'Tab':
				return this.move(event, 0, event.shiftKey ? -1 : 1);
			case 'Escape':
				// A selected cell or range becomes its rows selected, as Notion's does; Escape again lets go of them
				if (this.isRange() || (isOnRow && selected.size === 0)) {
					this.input.onSelectRows(new Set(this.areaRows().map((row) => row.path)));
					this.$rangeEnd.set(null);
				} else if (selected.size > 0) {
					this.input.onSelectRows(new Set());
				} else {
					this.$cursor.set(null);
				}
				return false;
			case 'Enter':
				if (cursor == null || !isOnRow) {
					return false;
				}
				if (event.shiftKey) {
					this.addBelow();
					return true;
				}
				this.startEditing(cursor, null);
				return true;
			case ' ':
				// Like Notion's: Space ticks a checkbox, types into a text cell and opens a picker, and never scrolls the page
				if (cursor == null || !isOnRow) {
					return false;
				}
				if (property?.type === 'checkbox') {
					this.startEditing(cursor, null);
				} else if (property == null || (isTextType(property.type) && isEditable(property))) {
					this.startEditing(cursor, ' ');
				} else if (isEditable(property)) {
					this.startEditing(cursor, null);
				}
				return true;
		}
		const isTyping = event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
		if (!isTyping || cursor == null || !isOnRow) {
			return false;
		}
		const typesText =
			property == null ||
			isTextType(property.type) ||
			['select', 'status', 'multi_select', 'relation'].includes(property.type);
		if (cursor === this.named) {
			this.addBelow(event.key);
			return true;
		}
		if (typesText && (property == null || isEditable(property))) {
			this.startEditing(cursor, event.key);
			return true;
		}
		return false;
	}

	/** The selected rows' cells, else the range's or the cell's, to the clipboard as text and an HTML table */
	copy(): void {
		const { page, selected } = this.input;
		const area = this.area();
		const rows = selected.size > 0 ? rowsAt(page, selected) : this.areaRows();
		const [left, right] =
			selected.size > 0 ? [0, this.columnCount() - 1] : [area?.left ?? 0, area?.right ?? 0];
		const cells = rows.map((row) => {
			const line: string[] = [];
			for (let column = left; column <= right; column++) {
				const property = this.propertyAt(column);
				line.push(property == null ? row.title : cellText(row.properties[property.name], property));
			}
			return line;
		});
		if (cells.length > 0) {
			this.host.copy(toTsv(cells), toHtmlTable(cells));
		}
	}

	/**
	 * Pasted cells from the range's or the cell's corner on, right and down; one value fills the whole range. Lines past
	 * the last row add rows, as Notion's do, and so do all of them right after a new row is named, as typing does.
	 */
	paste(text: string): void {
		const area = this.area();
		if (area == null || this.input.isReadOnly) {
			return;
		}
		const grid = fromTsv(text);
		const isFill = grid.length === 1 && grid[0]?.length === 1 && this.isRange();
		const isNamed = this.$cursor.get() === this.named && area.top === this.lines.length - 1;
		const top = area.top + (isNamed ? 1 : 0);
		const height = isFill ? area.bottom - area.top + 1 : grid.length;
		const pasted: TPaste = { renames: [], writes: [], rows: [] };
		let left = 0;
		for (let r = 0; r < height; r++) {
			const line = isFill ? undefined : grid[r];
			const width = isFill ? area.right - area.left + 1 : (line?.length ?? 0);
			const isPastLast = top + r >= this.lines.length;
			const row = isPastLast ? undefined : this.rowOfLine(this.lines[top + r] ?? -1);
			const added: TNewRowCells = { title: '', values: {} };
			for (let c = 0; c < width; c++) {
				const column = area.left + c;
				const property = this.propertyAt(column);
				const cell = (isFill ? grid[0]?.[0] : line?.[c])?.trim() ?? '';
				if (column >= this.columnCount() || (row == null && !isPastLast)) {
					left += cell === '' ? 0 : 1;
				} else if (property == null) {
					const title = cell.replace(/\s*\n\s*/g, ' ');
					if (row == null) {
						added.title = title;
					} else if (title !== '' && title !== row.title) {
						pasted.renames.push([row, title]);
					}
				} else if (isEditable(property)) {
					const value = pastedValue(cell, property);
					// Text that isn't a value of the column's type, such as a word in a number's, leaves the cell as it was
					if (cell !== '' && value == null) {
						left++;
					} else if (row != null) {
						pasted.writes.push([row, property.name, value]);
					} else if (cell !== '') {
						added.values[property.name] = value;
					}
				}
			}
			if (added.title !== '' || Object.keys(added.values).length > 0) {
				pasted.rows.push(added);
			}
		}
		this.input.onPaste(pasted);
		if (left > 0) {
			this.host.tellLeftOut(left);
		}
	}

	/** Backspace and Delete: the range's or the cell's values, not the title, as Notion clears them */
	clear(): void {
		if (this.input.isReadOnly) {
			return;
		}
		const area = this.area();
		const writes: TCellWrite[] = [];
		for (const row of this.areaRows()) {
			for (let column = area?.left ?? 0; column <= (area?.right ?? -1); column++) {
				const property = this.propertyAt(column);
				const value = property == null ? undefined : row.properties[property.name];
				const isEmpty = value == null || value === '' || value === false;
				if (property != null && isEditable(property) && !isEmpty) {
					writes.push([row, property.name, property.type === 'checkbox' ? false : null]);
				}
			}
		}
		this.input.onSetValues(writes);
	}

	/**
	 * Notion's fill handle on the range's bottom-right corner: dragged down or right, it spans the cells it passes, and
	 * on release they repeat the range's values, down its columns or along its rows, as one step for ⌘Z. A value going
	 * to a column of another type is read as that column's, as a paste is. The title column is never filled. Returns
	 * whether a drag started, which needs a cursor.
	 */
	startFill(): boolean {
		const area = this.area();
		if (area == null) {
			return false;
		}
		this.fill = { source: area, target: area };
		return true;
	}

	/** The fill handle's drag over `cell`, which spans down or right from the range, whichever it went further */
	fillTo(cell: { line: number; column: number }): void {
		if (this.fill == null) {
			return;
		}
		const { source, target } = this.fill;
		const line = this.lines.indexOf(cell.line);
		const down = line - source.bottom;
		const right = cell.column - source.right;
		const next =
			down > 0 && down >= right
				? { ...source, bottom: line }
				: right > 0
					? { ...source, right: cell.column }
					: source;
		if (next.bottom === target.bottom && next.right === target.right) {
			return;
		}
		this.fill = { source, target: next };
		const top = this.cellOn(this.lines[next.top] ?? -1, next.left);
		const bottom = this.cellOn(this.lines[next.bottom] ?? -1, next.right);
		if (top != null && bottom != null) {
			this.$cursor.set(top);
			this.$rangeEnd.set(bottom);
		}
	}

	/** The fill handle let go: the spanned cells outside the range take its values */
	endFill(): void {
		const fill = this.fill;
		this.fill = null;
		if (fill != null) {
			this.fillCells(fill.source, fill.target);
		}
		this.host.focus();
	}

	/** A row's checkbox in the gutter: ticks or unticks it, and Shift ticks every row from the one ticked last */
	tick(path: string, isExtending: boolean): void {
		const next = new Set(this.input.selected);
		const paths = this.loadedRows().map((row) => row.path);
		const from = this.tickedLast == null ? -1 : paths.indexOf(this.tickedLast);
		const to = paths.indexOf(path);
		if (isExtending && from >= 0 && to >= 0) {
			for (const each of paths.slice(Math.min(from, to), Math.max(from, to) + 1)) {
				next.add(each);
			}
		} else if (!next.delete(path)) {
			next.add(path);
		}
		this.tickedLast = path;
		this.$cursor.set(null);
		this.$rangeEnd.set(null);
		this.input.onSelectRows(next);
		this.host.focus();
	}

	/** Rows are grabbed to be dragged: they are the ones selected, as in Notion, and the keys act on them */
	carry(paths: readonly string[]): void {
		this.$cursor.set(null);
		this.$rangeEnd.set(null);
		this.input.onSelectRows(new Set(paths));
		this.host.focus();
	}

	/** The header's box: ticks every row fetched, and lets go of them while some are ticked */
	tickAll(): void {
		this.tickedLast = null;
		this.$cursor.set(null);
		this.$rangeEnd.set(null);
		const { selected } = this.input;
		this.input.onSelectRows(
			selected.size > 0 ? new Set() : new Set(this.loadedRows().map((row) => row.path))
		);
		this.host.focus();
	}

	/**
	 * The selected rows to Trash, which asks first for more than one; the rows leave the selection as they go, and a
	 * Cancel keeps it
	 */
	trashSelected(): void {
		if (this.input.isReadOnly) {
			return;
		}
		this.input.onTrash([...this.input.selected]);
	}

	// An arrow or Tab: Shift with an arrow moves the range's far corner, as in a spreadsheet, and Tab wraps to the next
	// or previous row
	private move(event: TEndingKey, rowDelta: number, columnDelta: number): boolean {
		const cursor = this.$cursor.get();
		const lastLine = this.lines.length - 1;
		const lastColumn = this.columnCount() - 1;
		if (event.shiftKey && event.key !== 'Tab' && cursor != null) {
			const end = this.$rangeEnd.get() ?? cursor;
			const at = this.lines.indexOf(this.lineOf(end.path, end.group));
			const line = this.lines[clamp(at + rowDelta, 0, lastLine)] ?? -1;
			const column = clamp(end.column + columnDelta, 0, lastColumn);
			this.$rangeEnd.set(this.cellOn(line, column) ?? { ...end, column });
			return true;
		}
		this.$rangeEnd.set(null);
		const at = cursor == null ? -1 : this.lines.indexOf(this.lineOf(cursor.path, cursor.group));
		if (cursor == null || at < 0) {
			// The first cell, or the one now where a row stood that left the view, such as by a value its filters leave out
			const start =
				cursor == null ? { line: 0, column: 0 } : { line: this.place, column: cursor.column };
			const cell = this.cellOn(this.lines[clamp(start.line, 0, lastLine)] ?? -1, start.column);
			if (cell != null) {
				this.$cursor.set(cell);
			}
			return true;
		}
		let column = cursor.column + columnDelta;
		let next = at + rowDelta;
		if (event.key === 'Tab' && column > lastColumn) {
			column = 0;
			next++;
		} else if (event.key === 'Tab' && column < 0) {
			column = lastColumn;
			next--;
		}
		// Tab past the table's last cell, or back past its first, stays there
		if (event.key === 'Tab' && (next < 0 || next > lastLine)) {
			return true;
		}
		// A row not fetched yet, after a jump down the table, keeps the cursor where it is
		const line = this.lines[clamp(next, 0, lastLine)] ?? -1;
		column = clamp(column, 0, lastColumn);
		this.$cursor.set(this.cellOn(line, column) ?? { ...cursor, column });
		return true;
	}

	// The cells of `target` outside `source`, each given the value of the source cell it repeats
	private fillCells(source: TArea, target: TArea): void {
		const height = source.bottom - source.top + 1;
		const width = source.right - source.left + 1;
		const writes: TCellWrite[] = [];
		for (let line = target.top; line <= target.bottom; line++) {
			const row = this.rowOfLine(this.lines[line] ?? -1);
			const from = this.rowOfLine(this.lines[source.top + ((line - source.top) % height)] ?? -1);
			for (let column = target.left; column <= target.right; column++) {
				if (line <= source.bottom && column <= source.right) {
					continue;
				}
				const property = this.propertyAt(column);
				const fromProperty = this.propertyAt(source.left + ((column - source.left) % width));
				if (
					row == null ||
					from == null ||
					property == null ||
					fromProperty == null ||
					!isEditable(property)
				) {
					continue;
				}
				const value = from.properties[fromProperty.name];
				writes.push([
					row,
					property.name,
					fromProperty.name === property.name
						? (value ?? null)
						: pastedValue(cellText(value, fromProperty), property)
				]);
			}
		}
		this.input.onSetValues(writes);
	}

	// The column's property, `null` for the title
	private propertyAt(column: number): TProperty | null {
		return this.input.columns[column - 1] ?? null;
	}

	// The title and the shown properties
	private columnCount(): number {
		return this.input.columns.length + 1;
	}

	private areaRows(): Row[] {
		const area = this.area();
		return area == null
			? []
			: this.lines.slice(area.top, area.bottom + 1).flatMap((line) => this.rowOfLine(line) ?? []);
	}

	private loadedRows(): Row[] {
		return this.lines.flatMap((line) => this.rowOfLine(line) ?? []);
	}
}

export interface TCell {
	path: string;
	/** The key of the group its row is listed in there, for a row in several; left out, the row's first line */
	group?: string | null;
	/** 0 is the title, then the shown properties */
	column: number;
}

export interface TEditing extends TCell {
	/** The key that started editing, which replaces the text */
	initialText: string | null;
}

/** A key, as far as ending editing and moving on from it go */
type TEndingKey = Pick<TGridKey, 'key' | 'shiftKey'>;

/** What ends editing, see `TableGridCx.takeEnding` */
type TEnding = TEndingKey | 'outside';

/** Cells as the table's row lines and columns, top to bottom and left to right */
export interface TArea {
	top: number;
	bottom: number;
	left: number;
	right: number;
}

/** A cell's new value: the row, the property's name and the value */
export type TCellWrite = [Row, string, unknown];

/** What pasted cells change: rows' new titles, rows' values, and the rows they add */
export interface TPaste {
	renames: [Row, string][];
	writes: TCellWrite[];
	rows: TNewRowCells[];
}

/** What a key press says, as a keyboard event has it */
export interface TGridKey {
	key: string;
	code: string;
	shiftKey: boolean;
	metaKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
}

/** What the grid does outside itself: focus and the clipboard */
export interface TTableGridHost {
	/** Gives the grid the keys again */
	focus: () => void;
	/** Focuses the hidden field a paste goes to, since WebKit pastes only where text can be typed */
	focusPaste: () => void;
	copy: (text: string, html: string) => void;
	/** Says that `count` pasted values weren't pasted, past the last column or not of their column's type */
	tellLeftOut: (count: number) => void;
}

export interface TTableGridInput {
	/** The fetched rows, those around the part in view */
	page: RowPage;
	/** Every line the table shows, see `rowItems` */
	items: TRowItem[];
	/** The shown properties, in order, after the title */
	columns: TProperty[];
	/** Where the row at a path is after its renames, see `PathFollower.latestPath` */
	latestPath: (path: string) => string;
	/** Rows ticked or selected from a range */
	selected: ReadonlySet<string>;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	/** Writes several cells as one step for ⌘Z */
	onSetValues: (writes: TCellWrite[]) => void;
	/** Writes pasted cells and adds their rows, as one step for ⌘Z */
	onPaste: (paste: TPaste) => void;
	/** Adds a row below the one at `below`, or last for `null`, see `TLayoutProps.onAddRow` */
	onAddRow: (group?: RowGroup, sub?: RowGroup | null, below?: string | null) => void;
	onSelectRows: (paths: ReadonlySet<string>) => void;
	/** Moves rows to Trash from the keys, asking first for more than one, see `TLayoutProps.onDeleteRows` */
	onTrash: (paths: string[]) => void;
	/** Opens a row as a click on its Open does */
	onOpen: (path: string) => void;
	/** Whether a rollup's cell opens its setup, on a database's own page */
	canSetUp?: boolean;
	/** Whether cells only show, see `useIsViewReadOnly` */
	isReadOnly: boolean;
}

const EMPTY_INPUT: TTableGridInput = {
	page: {
		matching: 0,
		offset: 0,
		total: 0,
		rows: [],
		groups: null,
		reverse: [],
		reads: [],
		readsVersions: false,
		totals: []
	},
	items: [],
	columns: [],
	latestPath: (path) => path,
	selected: new Set(),
	onSetValue: () => undefined,
	onSetValues: () => undefined,
	onPaste: () => undefined,
	onAddRow: () => undefined,
	onSelectRows: () => undefined,
	onTrash: () => undefined,
	onOpen: () => undefined,
	isReadOnly: false
};

const NO_HOST: TTableGridHost = {
	focus: () => undefined,
	focusPaste: () => undefined,
	copy: () => undefined,
	tellLeftOut: () => undefined
};

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}
