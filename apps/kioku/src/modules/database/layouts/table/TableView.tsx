import { useCompute, useEventCallback } from 'feature-react/state';
import React from 'react';
import { flushSync } from 'react-dom';
import { BotIcon, Button, Checkbox } from '@/components';
import type { Row, RowGroup, RowPage, Total } from '@/environment';
import { cn, useScrollEdges } from '@/lib';
import { writeClipboard } from '../../../editor';
import {
	moveToTrash,
	nodeOf,
	openMode,
	pageTitle,
	ShownTitle,
	useWorkspace,
	type TOpenMode,
	type TOpenPagesIn
} from '../../../workspace';
import { cellText, fromTsv, pastedValue, toHtmlTable, toTsv } from '../../cell-clipboard';
import { columnWidth, END_CELL, nameWidth } from '../../column-widths';
import {
	calculatedText,
	CALCULATIONS,
	COMPUTED_TYPES,
	TITLE,
	type TDatabaseSchema,
	type TProperty
} from '../../database';
import { GroupHeader } from '../../GroupHeader';
import { NewRow } from '../../NewRow';
import { isEditable, isTextType, PropertyField } from '../../PropertyField';
import { AddPropertyButton, ColumnHeader, type TDatabaseControls } from '../../PropertyMenu';
import { rowAt, rowIndex, type TRowItem } from '../../row-window';
import { groupLabel } from '../../rows';
import { SelectionBar } from '../../SelectionBar';
import { usePointerDrag } from '../../use-pointer-drag';
import { useShownRows, useVirtualRows } from '../../use-virtual-rows';

// Notion-style cell editing keeps hairline column edges to aim at, with row hairlines like the page's Markdown
// tables
const COLUMN_DIVIDER = 'border-base-content/9 border-l-[0.5px]';
// The header is the frame's top band, in the fill of the page's Markdown tables, opaque so the pinned Name column
// covers what scrolls under it, with the rows' column rules and a hairline under it
const HEADER_ROW =
	'text-muted text-left text-xs [&>th]:bg-(--base-300) [&>th]:border-base-content/9 [&>th]:border-b-[0.5px] [&>th+th]:border-l-[0.5px]';
/*
 * One rounded hairline frame holds the header, the rows and "New page", in three parts so the selection bar above the
 * header stays outside it: the header's band at its top, the rows between its sides, and `TABLE_FRAME_END` around
 * the view's foot under them, see table.tsx. The frame is drawn around the parts that scroll sideways, so their fade
 * leaves it whole.
 */
// A full-page database's table meets the edge of the area that scrolls, open and square there, as Notion's
const FRAME_SIDES =
	'border-base-content/13 border-x-[0.5px] group-data-break-out/content:border-r-0';
const FRAME_TOP = cn(
	FRAME_SIDES,
	'overflow-hidden rounded-t-(--radius-card) border-t-[0.5px] group-data-break-out/content:rounded-tr-none'
);
export const TABLE_FRAME_END = cn(
	FRAME_SIDES,
	'rounded-b-(--radius-card) border-b-[0.5px] group-data-break-out/content:rounded-br-none'
);
// A hover fill laid over the panel, opaque for the same reason
const BODY_ROW =
	'group [&>td]:bg-base-200 [&>td]:border-base-content/9 [&>td]:border-b-[0.5px] [&>td]:transition-colors [&>td]:duration-100 hover:[&>td]:bg-[color:color-mix(in_oklch,var(--base-content)_4%,var(--base-200))]';
// Name stays in place while the other columns scroll sideways, with a hairline and a soft shadow at its edge
// once something is under it
const PINNED =
	'sticky left-0 z-[1] group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.16)] dark:group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.5)]';
// Long values run into the cell's right padding and fade out there, like titles elsewhere, instead of clipping
const FADE = 'overflow-hidden mask-fade-r';
// Types whose cells end in a button or align right, so they keep an ellipsis
const NO_FADE = new Set(['url', 'email', 'phone', 'number', 'checkbox']);

interface TCell {
	path: string;
	/** 0 is the title, then the shown properties */
	column: number;
}

interface TEditing extends TCell {
	/** The key that started editing, which replaces the text */
	initialText: string | null;
}

/**
 * Rows as a table, one column per shown property. Cells edit in place like Notion: click or Enter edits,
 * arrow keys and Tab move between cells, Escape leaves, and typing on a text cell starts editing with that key.
 * Like a spreadsheet, Shift with the arrows or a click spans a range of cells, Backspace clears them, and ⌘C and ⌘V
 * copy and paste them as tab-separated text. Escape on a range selects its rows, for the selection bar's actions.
 * Only the rows near the visible part render, so a table of thousands scrolls like a short one.
 */
export const TableView: React.FC<TTableViewProps> = (props) => {
	const {
		folder,
		page,
		items,
		columns: allColumns,
		properties,
		schemas,
		groupProperty,
		groupName,
		controls,
		wrapped,
		widths,
		onResizeColumn,
		openIn,
		onOpenRow,
		onShowRows,
		onToggleGroup,
		onSetValue,
		onRename,
		selected,
		onSelectRows,
		hasRowBoxes,
		onCreateIn
	} = props;
	const workspace = useWorkspace();
	// The hidden field a paste goes to, since WebKit pastes only where text can be typed
	const pasteRef = React.useRef<HTMLTextAreaElement>(null);
	// The grid: the header and the rows, which take the keys
	const boxRef = React.useRef<HTMLDivElement>(null);
	// The rows' sideways scrolling, which the header follows
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const headRef = React.useRef<HTMLDivElement>(null);
	const endedByKeyRef = React.useRef(false);
	const [cursor, setCursor] = React.useState<TCell | null>(null);
	const [editing, setEditing] = React.useState<TEditing | null>(null);
	// The range's other corner, the cursor being the one it started from
	const [rangeEnd, setRangeEnd] = React.useState<TCell | null>(null);
	// Rows changed outside Kioku lock until the change is reviewed, like pages do
	const lockedKey = useCompute(
		workspace.versions.$outside,
		(list) => list.map((change) => change.path).join('\n'),
		[]
	);
	const locked = React.useMemo(() => new Set(lockedKey.split('\n')), [lockedKey]);

	const virtual = useVirtualRows(boxRef, items.length, (i) =>
		items[i]?.kind === 'group' ? GROUP_HEIGHT : ROW_HEIGHT
	);
	useShownRows(virtual.items, items, onShowRows);
	// The lines holding rows, which the keys move between
	const rowLines = React.useMemo(
		() => items.flatMap((item, i) => (item.kind === 'row' ? [i] : [])),
		[items]
	);
	const lineOf = (path: string): number => {
		const index = rowIndex(page, path);
		return index < 0 ? -1 : items.findIndex((item) => item.kind === 'row' && item.index === index);
	};
	const rowOfLine = (line: number): Row | undefined => {
		const item = items[line];
		return item?.kind === 'row' ? rowAt(page, item.index) : undefined;
	};

	// Columns take their type's width and Name fits the titles first fetched, then keeps its width, as Notion's
	// columns do, rather than shifting while rows scroll into view or a sort brings others. A table wider than its
	// place, also in a page's column, scrolls sideways with every column, like Notion's inline tables.
	const isEmbedded = controls == null;
	const fetchedWidth = React.useMemo(
		() =>
			nameWidth(
				page.rows.map((row) => pageTitle(row.path)),
				measureTitle
			),
		[page.rows]
	);
	const settledTitle = useSettledWidth(folder, fetchedWidth, page.rows.length > 0);
	// At least as wide as the header's icon and 13px name, so a name such as Start never cuts off
	const naturalWidths = React.useMemo(
		() =>
			allColumns.map((property) =>
				Math.max(
					columnWidth(property.type),
					Math.min(220, Math.ceil((measureTitle(property.name) * 13) / 14) + 36)
				)
			),
		[allColumns]
	);
	// A column dragged to a width keeps it, in the view; the one being dragged follows the pointer
	const [dragged, setDragged] = React.useState<{ name: string; width: number } | null>(null);
	const titleWidth = dragged?.name === TITLE ? dragged.width : (widths?.[TITLE] ?? settledTitle);
	const allWidths = React.useMemo(
		() =>
			allColumns.map((property, i) =>
				dragged?.name === property.name
					? dragged.width
					: (widths?.[property.name] ?? naturalWidths[i] ?? 0)
			),
		[allColumns, naturalWidths, widths, dragged]
	);
	const resizeColumn = useEventCallback((name: string, width: number, isDone: boolean): void => {
		if (!isDone) {
			setDragged({ name, width });
			return;
		}
		setDragged(null);
		const at = allColumns.findIndex((p) => p.name === name);
		const natural = name === TITLE ? settledTitle : (naturalWidths[at] ?? width);
		// A click on the edge, without a drag, writes nothing
		if (width !== (widths?.[name] ?? natural)) {
			onResizeColumn?.(name, width);
		}
	});
	const headWidths = React.useMemo(() => [titleWidth, ...allWidths], [titleWidth, allWidths]);
	const minWidths = React.useMemo(
		// Notion's columns go down to 100px; a type narrower than that, such as a checkbox, to its own width
		() => [settledTitle, ...naturalWidths].map((natural) => Math.min(COLUMN_MIN, natural)),
		[settledTitle, naturalWidths]
	);
	const columns = allColumns;
	const tableWidth = allWidths.reduce((sum, w) => sum + w, titleWidth) + END_CELL;
	const shownColumns = useShownColumns(scrollRef, titleWidth, allWidths);
	const cursorLine = cursor == null ? -1 : lineOf(cursor.path);
	const columnCount = columns.length + 1;

	const { virtualizer } = virtual;
	React.useEffect(() => {
		if (cursor == null) {
			return;
		}
		const cell = boxRef.current?.querySelector(
			`[data-cell="${CSS.escape(`${cursor.path}:${cursor.column}`)}"]`
		);
		if (cell != null) {
			cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		} else if (cursorLine >= 0) {
			virtualizer.scrollToIndex(cursorLine);
		}
		// Only a moved cursor scrolls, not rows arriving while the person scrolls away from it
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [cursor]);

	const edges = useScrollEdges(scrollRef, 'x');
	const propertyAt = (column: number): TProperty | null => columns[column - 1] ?? null;
	const peeked = useCompute(workspace.$peek, (peek) => peek?.path ?? null);
	// Once the peek moves to another row, by ↑ and ↓ in it, the row under the still pointer loses its hover and Open
	// until the pointer moves, so only the peeked row looks chosen
	const [movedFor, setMovedFor] = React.useState<string | null>(null);
	const isHoverQuiet = peeked != null && movedFor !== peeked;

	// The range as rows of the table's lines and columns, or the cursor's cell alone
	const area = ((): { top: number; bottom: number; left: number; right: number } | null => {
		if (cursor == null) {
			return null;
		}
		const at = rowLines.indexOf(cursorLine);
		const end = rangeEnd ?? cursor;
		const to = rowLines.indexOf(lineOf(end.path));
		if (at < 0 || to < 0) {
			return null;
		}
		return {
			top: Math.min(at, to),
			bottom: Math.max(at, to),
			left: Math.min(cursor.column, end.column),
			right: Math.max(cursor.column, end.column)
		};
	})();
	const isRange =
		area != null && (area.top !== area.bottom || area.left !== area.right) && rangeEnd != null;
	const areaRows = (): Row[] =>
		area == null
			? []
			: rowLines.slice(area.top, area.bottom + 1).flatMap((line) => rowOfLine(line) ?? []);

	// Writes several cells as one step for ⌘Z
	const setValues = (writes: [Row, string, unknown][]): void => {
		void workspace.history.joined(async () => {
			for (const [row, name, value] of writes) {
				onSetValue(row, name, value);
			}
		});
	};

	// Backspace and Delete: the range's or the cell's values, not the title, as Notion clears them
	const clearCells = (): void => {
		const writes: [Row, string, unknown][] = [];
		for (const row of areaRows()) {
			for (let column = area?.left ?? 0; column <= (area?.right ?? -1); column++) {
				const property = propertyAt(column);
				const value = property == null ? undefined : row.properties[property.name];
				const isEmpty = value == null || value === '' || value === false;
				if (property != null && isEditable(property) && !locked.has(row.path) && !isEmpty) {
					writes.push([row, property.name, property.type === 'checkbox' ? false : null]);
				}
			}
		}
		setValues(writes);
	};

	// The selected rows' cells, else the range's or the cell's, as text and an HTML table
	const copyCells = (): void => {
		const rows = selected.size > 0 ? page.rows.filter((r) => selected.has(r.path)) : areaRows();
		const [left, right] =
			selected.size > 0 ? [0, columnCount - 1] : [area?.left ?? 0, area?.right ?? 0];
		const cells = rows.map((row) => {
			const line: string[] = [];
			for (let column = left; column <= right; column++) {
				const property = propertyAt(column);
				line.push(property == null ? row.title : cellText(row.properties[property.name], property));
			}
			return line;
		});
		if (cells.length > 0) {
			void writeClipboard(toTsv(cells), toHtmlTable(cells)).catch((error: unknown) =>
				console.error(error)
			);
		}
	};

	// Pasted cells from the range's or the cell's corner on, right and down; one value fills the whole range
	const pasteCells = (text: string): void => {
		if (area == null) {
			return;
		}
		const grid = fromTsv(text);
		const isFill = grid.length === 1 && grid[0]?.length === 1 && isRange;
		const rows = rowLines.slice(area.top).flatMap((line) => rowOfLine(line) ?? []);
		const writes: [Row, string, unknown][] = [];
		const height = isFill ? area.bottom - area.top + 1 : grid.length;
		for (let r = 0; r < height && r < rows.length; r++) {
			const row = rows[r];
			const line = isFill ? null : grid[r];
			const width = isFill ? area.right - area.left + 1 : (line?.length ?? 0);
			for (let c = 0; c < width; c++) {
				const column = area.left + c;
				const property = propertyAt(column);
				const cellText = isFill ? (grid[0]?.[0] ?? '') : (line?.[c] ?? '');
				if (row == null || column >= columnCount || locked.has(row.path)) {
					continue;
				}
				if (property == null) {
					const title = cellText.trim();
					if (title !== '' && title !== row.title) {
						onRename(row, title);
					}
				} else if (isEditable(property)) {
					writes.push([row, property.name, pastedValue(cellText, property)]);
				}
			}
		}
		setValues(writes);
	};

	// MARK: - Fill handle

	// The cells of `target` outside `source`, each given the value of the source cell it repeats
	const fillCells = (source: TArea, target: TArea): void => {
		const height = source.bottom - source.top + 1;
		const width = source.right - source.left + 1;
		const writes: [Row, string, unknown][] = [];
		for (let line = target.top; line <= target.bottom; line++) {
			const row = rowOfLine(rowLines[line] ?? -1);
			const from = rowOfLine(rowLines[source.top + ((line - source.top) % height)] ?? -1);
			for (let column = target.left; column <= target.right; column++) {
				if (line <= source.bottom && column <= source.right) {
					continue;
				}
				const property = propertyAt(column);
				const fromProperty = propertyAt(source.left + ((column - source.left) % width));
				if (
					row == null ||
					from == null ||
					property == null ||
					fromProperty == null ||
					!isEditable(property) ||
					locked.has(row.path)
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
		setValues(writes);
	};

	/**
	 * Notion's fill handle on the range's bottom-right corner: dragged down or right, it spans the cells it passes, and
	 * on release they repeat the range's values, down its columns or along its rows, as one step for ⌘Z. A value going
	 * to a column of another type is read as that column's, as a paste is. The title column is never filled.
	 */
	const startFill = useEventCallback((event: React.PointerEvent): void => {
		if (area == null || event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const source = area;
		let target = source;
		const corner = (at: typeof source): void => {
			const top = rowOfLine(rowLines[at.top] ?? -1);
			const bottom = rowOfLine(rowLines[at.bottom] ?? -1);
			if (top != null && bottom != null) {
				setCursor({ path: top.path, column: at.left });
				setRangeEnd({ path: bottom.path, column: at.right });
			}
		};
		const onMove = (e: PointerEvent): void => {
			const found = document
				.elementFromPoint(e.clientX, e.clientY)
				?.closest<HTMLElement>('[data-cell]')?.dataset['cell'];
			if (found == null) {
				return;
			}
			const split = found.lastIndexOf(':');
			const line = rowLines.indexOf(lineOf(found.slice(0, split)));
			const column = Number(found.slice(split + 1));
			const down = line - source.bottom;
			const right = column - source.right;
			const next =
				down > 0 && down >= right
					? { ...source, bottom: line }
					: right > 0
						? { ...source, right: column }
						: source;
			if (next.bottom !== target.bottom || next.right !== target.right) {
				target = next;
				corner(target);
			}
		};
		const onUp = (): void => {
			window.removeEventListener('pointermove', onMove);
			fillCells(source, target);
			boxRef.current?.focus({ preventScroll: true });
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp, { once: true });
	});

	// The handle shows on the selected cell or range, unless it holds the title or a cell is being edited
	const fillCorner =
		area != null && area.left > 0 && editing == null && selected.size === 0 ? area : null;

	// Notion's row checkboxes, in the gutter left of the table: a hovered row's, and every row's while some are ticked.
	// They tick rows into the selection the floating bar acts on; Shift-click ticks every row from the one ticked last.
	const canTick = hasRowBoxes;
	const [hoveredRow, setHoveredRow] = React.useState<string | null>(null);
	const tickedLastRef = React.useRef<string | null>(null);
	const loadedRows = (): Row[] => rowLines.flatMap((line) => rowOfLine(line) ?? []);
	const tickRow = (path: string, isExtending: boolean): void => {
		const next = new Set(selected);
		const paths = loadedRows().map((row) => row.path);
		const from = tickedLastRef.current == null ? -1 : paths.indexOf(tickedLastRef.current);
		const to = paths.indexOf(path);
		if (isExtending && from >= 0 && to >= 0) {
			for (const each of paths.slice(Math.min(from, to), Math.max(from, to) + 1)) {
				next.add(each);
			}
		} else if (!next.delete(path)) {
			next.add(path);
		}
		tickedLastRef.current = path;
		setCursor(null);
		setRangeEnd(null);
		onSelectRows(next);
		boxRef.current?.focus({ preventScroll: true });
	};
	// The header's box ticks every row fetched, and lets go of them while some are ticked
	const tickAll = (): void => {
		tickedLastRef.current = null;
		setCursor(null);
		setRangeEnd(null);
		onSelectRows(selected.size > 0 ? new Set() : new Set(loadedRows().map((row) => row.path)));
		boxRef.current?.focus({ preventScroll: true });
	};
	const firstLine = virtual.items[0];
	const gutterRows = virtual.items.flatMap((line) => {
		const row = rowOfLine(line.index);
		return row == null || firstLine == null
			? []
			: [{ row, top: virtual.before + line.start - firstLine.start, height: line.size }];
	});

	const selectCell = useEventCallback((cell: TCell, isExtending: boolean): void => {
		if (isExtending && cursor != null) {
			setRangeEnd(cell);
			return;
		}
		setCursor(cell);
		setRangeEnd(null);
		if (selected.size > 0) {
			onSelectRows(new Set());
		}
	});

	const startEditing = useEventCallback((cell: TCell, initialText: string | null): void => {
		const property = propertyAt(cell.column);
		const row = page.rows.find((r) => r.path === cell.path);
		setCursor(cell);
		if (locked.has(cell.path)) {
			return;
		}
		if (property?.type === 'checkbox' && row != null && isEditable(property)) {
			onSetValue(row, property.name, row.properties[property.name] !== true);
			return;
		}
		if (property == null || isEditable(property)) {
			setEditing({ ...cell, initialText });
		}
	});

	const stopEditing = useEventCallback((): void => {
		// Ended with Enter, Escape or Tab: back to the table at once, so the next key already moves. Waiting a
		// frame lost the keys of anyone typing ahead.
		if (endedByKeyRef.current) {
			endedByKeyRef.current = false;
			// The editor must be gone before the table takes focus, or its blur would commit a second time
			// eslint-disable-next-line @eslint-react/dom-no-flush-sync
			flushSync(() => setEditing(null));
			boxRef.current?.focus({ preventScroll: true });
			return;
		}
		setEditing(null);
		// Ended by a click: back to the table unless the click went to something else
		requestAnimationFrame(() => {
			if (document.activeElement == null || document.activeElement === document.body) {
				boxRef.current?.focus({ preventScroll: true });
			}
		});
	});

	const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		// Keys in an editor, also one in a popover, which React passes up the tree
		if (event.target !== event.currentTarget || editing != null || !rowLines.length) {
			return;
		}
		const move = (rowDelta: number, columnDelta: number): void => {
			event.preventDefault();
			// Shift with an arrow moves the range's far corner, as in a spreadsheet
			if (event.shiftKey && event.key !== 'Tab' && cursor != null) {
				const end = rangeEnd ?? cursor;
				const at = rowLines.indexOf(lineOf(end.path));
				const row = rowOfLine(
					rowLines[Math.max(0, Math.min(rowLines.length - 1, at + rowDelta))] ?? -1
				);
				setRangeEnd({
					path: row?.path ?? end.path,
					column: Math.max(0, Math.min(columnCount - 1, end.column + columnDelta))
				});
				return;
			}
			setRangeEnd(null);
			const at = rowLines.indexOf(cursorLine);
			if (cursor == null || at < 0) {
				const first = rowOfLine(rowLines[0] ?? -1);
				if (first != null) {
					setCursor({ path: first.path, column: 0 });
				}
				return;
			}
			let column = cursor.column + columnDelta;
			let next = at + rowDelta;
			// Tab wraps to the next or previous row
			if (event.key === 'Tab' && column >= columnCount) {
				column = 0;
				next++;
			} else if (event.key === 'Tab' && column < 0) {
				column = columnCount - 1;
				next--;
			}
			// A row not fetched yet, after a jump down the table, keeps the cursor where it is
			const row = rowOfLine(rowLines[Math.max(0, Math.min(rowLines.length - 1, next))] ?? -1);
			setCursor({
				path: row?.path ?? cursor.path,
				column: Math.max(0, Math.min(columnCount - 1, column))
			});
		};
		const property = cursor == null ? null : propertyAt(cursor.column);
		const isCommand = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
		if (isCommand && event.code === 'KeyC' && (cursor != null || selected.size > 0)) {
			event.preventDefault();
			copyCells();
			return;
		}
		// The paste lands in the hidden field, whose paste event the grid reads
		if (isCommand && event.code === 'KeyV' && cursor != null) {
			pasteRef.current?.focus({ preventScroll: true });
			return;
		}
		if (event.key === 'Backspace' || event.key === 'Delete') {
			// Never the browser's Back, and on selected rows the selection bar's Move to Trash
			event.preventDefault();
			if (selected.size > 0) {
				void moveToTrash(workspace, ...[...selected].map((path) => nodeOf(workspace, path)));
				onSelectRows(new Set());
			} else if (cursor != null) {
				clearCells();
			}
			return;
		}
		switch (event.key) {
			case 'ArrowUp':
				return move(-1, 0);
			case 'ArrowDown':
				return move(1, 0);
			case 'ArrowLeft':
				return move(0, -1);
			case 'ArrowRight':
				return move(0, 1);
			case 'Tab':
				return move(0, event.shiftKey ? -1 : 1);
			case 'Escape':
				// A range becomes its rows selected, as Notion's does; Escape again lets go of them
				if (isRange) {
					onSelectRows(new Set(areaRows().map((row) => row.path)));
					setRangeEnd(null);
				} else if (selected.size > 0) {
					onSelectRows(new Set());
				} else {
					setCursor(null);
				}
				return;
			case 'Enter':
				if (cursor != null && cursorLine >= 0) {
					event.preventDefault();
					startEditing(cursor, null);
				}
				return;
			case ' ':
				// Like Notion's: Space ticks a checkbox and types into a text cell, and never scrolls the page
				if (cursor == null || cursorLine < 0) {
					return;
				}
				event.preventDefault();
				if (property?.type === 'checkbox') {
					startEditing(cursor, null);
				} else if (property == null || (isTextType(property.type) && isEditable(property))) {
					startEditing(cursor, ' ');
				}
				return;
		}
		const isTyping = event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
		if (isTyping && cursor != null && cursorLine >= 0) {
			const typesText =
				property == null ||
				isTextType(property.type) ||
				['select', 'status', 'multi_select', 'relation'].includes(property.type);
			if (typesText && (property == null || isEditable(property))) {
				event.preventDefault();
				startEditing(cursor, event.key);
			}
		}
	};

	const colgroup = (
		<colgroup>
			<col style={{ width: titleWidth }} />
			{columns.map((property, i) => (
				<col key={property.name} style={{ width: allWidths[i] }} />
			))}
			<col />
		</colgroup>
	);
	// The last column takes what is left, at least the room its button needs
	const tableStyle = { width: `max(100%, ${tableWidth}px)` };

	return (
		<div
			ref={boxRef}
			role="grid"
			tabIndex={0}
			aria-label="Pages"
			onKeyDown={onKeyDown}
			onPaste={(e) => {
				// A paste into a cell's editor is the editor's
				if (e.target !== pasteRef.current && e.target !== e.currentTarget) {
					return;
				}
				e.preventDefault();
				pasteCells(e.clipboardData.getData('text/plain'));
				boxRef.current?.focus({ preventScroll: true });
			}}
			// Editors, also those in popovers, pass their keys up the React tree first
			onKeyDownCapture={(e) => {
				endedByKeyRef.current = ['Enter', 'Escape', 'Tab'].includes(e.key);
			}}
			onBlur={(e) => {
				if (editing == null && !e.currentTarget.contains(e.relatedTarget)) {
					setCursor(null);
				}
			}}
			onPointerMove={() => {
				if (movedFor !== peeked) {
					setMovedFor(peeked);
				}
			}}
			data-overflow-end={edges['data-overflow-end']}
			data-scrolled={edges['data-overflow-start']}
			data-hover-quiet={isHoverQuiet ? '' : undefined}
			// A column, so the header's margin below stays its own, see the header
			className={cn(
				'group/grid flex flex-col outline-none',
				QUIET_HOVER,
				// A range or selected rows are the table's, never the browser's text selection
				(isRange || selected.size > 0) && 'select-none'
			)}
		>
			{/*
			 * The header sticks to the top of the page while its rows scroll past, like Notion's. It is a table of its
			 * own, since the rows' sideways scrolling would hold a sticky header inside it, and follows that scrolling.
			 * A margin below it as tall as a row and the sideways scroll bar, which the rows take back, ends its sticking
			 * one row before the table does: it leaves with the last row instead of staying over it, above what follows.
			 * Its fill stays opaque under the faded edge, so rows scrolling under it never show through.
			 */}
			<textarea
				ref={pasteRef}
				aria-hidden
				tabIndex={-1}
				onBlur={(e) => {
					e.currentTarget.value = '';
				}}
				className="pointer-events-none fixed top-0 left-0 size-px opacity-0"
			/>
			<div
				className="group/head bg-base-200 sticky top-0 z-[2] mb-10"
				onPointerEnter={() => setHoveredRow(null)}
			>
				{canTick ? (
					<div
						className={cn(
							'absolute bottom-0 -left-8 flex h-8 w-8 items-center justify-center',
							selected.size === 0 && 'opacity-0 group-hover/head:opacity-100'
						)}
					>
						<Checkbox
							aria-label="Select all"
							checked={selected.size > 0 && selected.size >= page.rows.length}
							indeterminate={selected.size > 0 && selected.size < page.rows.length}
							onClick={(e) => {
								e.preventDefault();
								tickAll();
							}}
						/>
					</div>
				) : null}
				{selected.size > 0 ? (
					<SelectionBar
						folder={folder}
						rows={page.rows.filter((row) => selected.has(row.path))}
						count={selected.size}
						properties={properties}
						onSet={(rows, name, value) => setValues(rows.map((row) => [row, name, value]))}
						onTrash={() => {
							void moveToTrash(workspace, ...[...selected].map((path) => nodeOf(workspace, path)));
							onSelectRows(new Set());
						}}
						onClear={() => onSelectRows(new Set())}
					/>
				) : null}
				<div className={FRAME_TOP}>
					<div
						ref={headRef}
						data-overflow-end={edges['data-overflow-end']}
						onWheel={(e) => {
							if (scrollRef.current != null && e.deltaX !== 0) {
								scrollRef.current.scrollLeft += e.deltaX;
							}
						}}
						className="scroll-fade-x overflow-hidden"
					>
						<table
							style={tableStyle}
							className="table-fixed border-separate border-spacing-0 text-sm"
						>
							{colgroup}
							<TableHead
								folder={folder}
								columns={columns}
								properties={properties}
								schemas={schemas}
								controls={controls}
								widths={headWidths}
								minWidths={minWidths}
								onResize={onResizeColumn == null ? null : resizeColumn}
							/>
						</table>
					</div>
				</div>
			</div>
			<div
				className={cn('relative -mt-10', FRAME_SIDES)}
				onPointerOver={(e) => {
					const tr = (e.target as Element).closest<HTMLElement>('tr[data-row-path]');
					if (tr != null) {
						setHoveredRow(tr.dataset['rowPath'] ?? null);
					}
				}}
				onPointerLeave={() => setHoveredRow(null)}
			>
				{canTick ? (
					<div className="absolute top-0 -left-8 w-8">
						{gutterRows.map(({ row, top, height }) =>
							selected.size > 0 || hoveredRow === row.path ? (
								<div
									key={row.path}
									style={{ top, height }}
									className="absolute inset-x-0 flex items-center justify-center"
									onPointerEnter={() => setHoveredRow(row.path)}
								>
									<Checkbox
										aria-label={`Select ${pageTitle(row.path)}`}
										checked={selected.has(row.path)}
										onClick={(e) => {
											e.preventDefault();
											tickRow(row.path, e.shiftKey);
										}}
									/>
								</div>
							) : (
								<div
									key={row.path}
									style={{ top, height }}
									className="absolute inset-x-0"
									onPointerEnter={() => setHoveredRow(row.path)}
								/>
							)
						)}
					</div>
				) : null}
				<div
					ref={scrollRef}
					data-slot="table-scroll"
					onScroll={(e) => {
						if (headRef.current != null) {
							headRef.current.scrollLeft = e.currentTarget.scrollLeft;
						}
						shownColumns.update();
					}}
					// The right edge fades while more columns are out of view, like lists elsewhere; the pinned Name column
					// covers the start. In a page the scroll bar shows on hover, like Notion's.
					data-overflow-end={edges['data-overflow-end']}
					className={cn('scroll-fade-x overflow-x-auto', isEmbedded && 'scrollbar-x')}
				>
					<table
						style={tableStyle}
						className="table-fixed border-separate border-spacing-0 text-sm"
					>
						{colgroup}
						<tbody>
							{virtual.before > 0 ? (
								<Spacer height={virtual.before} columns={columnCount + 1} />
							) : null}
							{virtual.items.map((line) => {
								const item = items[line.index];
								if (item == null) {
									return null;
								}
								if (item.kind === 'group') {
									return (
										<tr key={item.key} ref={virtualizer.measureElement} data-index={line.index}>
											<th
												colSpan={columnCount + 1}
												scope="colgroup"
												className="p-0 pt-2 text-left font-normal"
											>
												<GroupHeader
													group={item.group}
													property={groupProperty}
													name={groupName}
													isCollapsed={item.isCollapsed}
													onToggle={() => onToggleGroup(item.key)}
													className="bg-base-content/4 hover:bg-base-content/7 mb-0.5 w-full rounded-(--radius-card)"
												/>
											</th>
										</tr>
									);
								}
								if (item.kind === 'new') {
									return (
										<tr key={item.key} ref={virtualizer.measureElement} data-index={line.index}>
											<td colSpan={columnCount + 1} className="p-0">
												<NewRow
													label={`New page in ${groupLabel(item.group.value, groupName)}`}
													onCreate={(title) => onCreateIn(item.group, title)}
												/>
											</td>
										</tr>
									);
								}
								const row = rowAt(page, item.index);
								if (row == null) {
									// A row whose window is still on its way, after a jump down the table
									return (
										<tr
											key={`row:${item.index}`}
											ref={virtualizer.measureElement}
											data-index={line.index}
											className={BODY_ROW}
										>
											<td colSpan={columnCount + 1} className="h-8" />
										</tr>
									);
								}
								return (
									<TableRow
										key={row.path}
										line={line.index}
										measureRef={virtualizer.measureElement}
										folder={folder}
										row={row}
										columns={columns}
										firstColumn={shownColumns.first}
										lastColumn={shownColumns.last}
										isLocked={locked.has(row.path)}
										wrapped={wrapped}
										cursorColumn={cursor?.path === row.path ? cursor.column : null}
										rangeColumns={
											isRange && area != null && isInArea(rowLines.indexOf(line.index), area)
												? `${area.left}:${area.right}`
												: null
										}
										fillColumn={
											fillCorner != null && rowLines.indexOf(line.index) === fillCorner.bottom
												? fillCorner.right
												: null
										}
										onFillStart={startFill}
										isSelected={selected.has(row.path)}
										editing={editing?.path === row.path ? editing : null}
										onSelect={selectCell}
										onStartEditing={startEditing}
										onStopEditing={stopEditing}
										onSetValue={onSetValue}
										onRename={onRename}
										isPeeked={peeked === row.path}
										openAs={openMode(openIn)}
										onOpen={onOpenRow}
									/>
								);
							})}
							{virtual.after > 0 ? (
								<Spacer height={virtual.after} columns={columnCount + 1} />
							) : null}
						</tbody>
						{page.totals.length > 0 ? (
							<TableFoot
								totals={page.totals}
								columns={columns}
								firstColumn={shownColumns.first}
								lastColumn={shownColumns.last}
							/>
						) : null}
					</table>
				</div>
			</div>
		</div>
	);
};

/**
 * Notion's calculation foot under the rows: under each column its Calculate, such as "Sum 42", worked out over every
 * matching row, so it holds while only the rows in view are fetched. Its columns follow the rows' windowing.
 */
const TableFoot: React.FC<{
	totals: readonly Total[];
	columns: TProperty[];
	firstColumn: number;
	lastColumn: number;
}> = (props) => {
	const { totals, columns, firstColumn, lastColumn } = props;
	const shown = (property: string | null): React.ReactNode => {
		const total = totals.find((t) => t.property === property);
		const calculation = CALCULATIONS.find((c) => c.id === total?.function);
		if (total == null || calculation == null) {
			return null;
		}
		return (
			<span className="flex h-8 items-center justify-end gap-1.5 px-2 text-xs whitespace-nowrap">
				<span className="text-subtle">{calculation.short}</span>
				<span className="text-base-content tabular-nums">
					{calculatedText(total.function, total.value)}
				</span>
			</span>
		);
	};
	return (
		<tfoot aria-label="Calculations">
			<tr className="[&>td]:bg-base-200 [&>td]:p-0">
				<td className={PINNED}>{shown(null)}</td>
				{firstColumn > 0 ? <td colSpan={firstColumn} /> : null}
				{columns.slice(firstColumn, lastColumn + 1).map((property) => (
					<td key={property.name}>{shown(property.name)}</td>
				))}
				{lastColumn < columns.length - 1 ? <td colSpan={columns.length - 1 - lastColumn} /> : null}
				<td />
			</tr>
		</tfoot>
	);
};

/** The column headers, apart from the rows so scrolling renders only rows */
const TableHead: React.FC<TTableHeadProps> = React.memo((props) => {
	const { folder, columns, properties, schemas, controls, widths, minWidths, onResize } = props;
	const rowRef = React.useRef<HTMLTableRowElement>(null);
	// Where a dragged column would go, as a place between the columns, 0 before the first
	const [dropAt, setDropAt] = React.useState<number | null>(null);
	const placeAt = (x: number): number =>
		[...(rowRef.current?.querySelectorAll<HTMLElement>('th[data-column]') ?? [])].filter((th) => {
			const box = th.getBoundingClientRect();
			return box.left + box.width / 2 < x;
		}).length;
	// A column's header dragged sideways reorders the view's columns, as Notion's does, writing `columns:` as the
	// Properties list does; Escape puts it back
	const drag = usePointerDrag<number>({
		isStartedOnItself: true,
		onMove: (_from, x) => setDropAt(placeAt(x)),
		onDrop: (from, x) => {
			setDropAt(null);
			const place = placeAt(x);
			const to = place > from ? place - 1 : place;
			const names = columns.map((p) => p.name);
			const [moved] = names.splice(from, 1);
			if (controls == null || moved == null || to === from) {
				return;
			}
			names.splice(to, 0, moved);
			controls.views.updateView((v) => ({ ...v, columns: names }));
		},
		onCancel: () => setDropAt(null)
	});
	const from = drag.dragging?.item ?? null;
	// The line shows only where the column would move to
	const line =
		from != null && dropAt != null && dropAt !== from && dropAt !== from + 1 ? dropAt : null;
	// The right edge of each column, dragged to resize it like Notion's
	const edge = (name: string, at: number): React.ReactNode =>
		onResize == null ? null : (
			<ColumnResizer
				label={`Resize ${name}`}
				width={widths[at] ?? 0}
				min={minWidths[at] ?? COLUMN_MIN}
				onResize={(width, isDone) => onResize(name, width, isDone)}
			/>
		);
	return (
		<thead>
			<tr ref={rowRef} className={HEADER_ROW}>
				<ColumnHeader
					folder={folder}
					property={null}
					properties={properties}
					schemas={schemas}
					controls={controls}
					className={PINNED}
					edge={edge(TITLE, 0)}
				/>
				{columns.map((property, i) => (
					<ColumnHeader
						key={property.name}
						folder={folder}
						property={property}
						properties={properties}
						schemas={schemas}
						controls={controls}
						edge={edge(property.name, i + 1)}
						drag={
							controls == null
								? undefined
								: {
										start: (event) => drag.start(i, event),
										wasDropped: drag.wasDropped,
										carried: from === i ? drag.dragging : null,
										line:
											line === i
												? 'left'
												: line === i + 1 && i === columns.length - 1
													? 'right'
													: null
									}
						}
					/>
				))}
				<th className="p-0 text-left">
					{controls != null ? (
						<AddPropertyButton
							folder={folder}
							properties={properties}
							schemas={schemas}
							editSchema={controls.editSchema}
							views={controls.views}
						/>
					) : null}
				</th>
			</tr>
		</thead>
	);
});

interface TTableHeadProps {
	folder: string;
	columns: TProperty[];
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	controls: TDatabaseControls | null;
	/** Each column's width in px, the title first */
	widths: readonly number[];
	/** The narrowest each column can be dragged to, the title first */
	minWidths: readonly number[];
	/** Follows a column's edge being dragged and its release; `null` where the widths can't be kept */
	onResize: ((name: string, width: number, isDone: boolean) => void) | null;
}

// Notion's narrowest column
const COLUMN_MIN = 100;
const COLUMN_MAX = 1200;

/**
 * A column's right edge, a 5px band that resizes it when dragged, as Notion's: the resize cursor on it, and a
 * line in the accent color along the header while it is hovered or dragged. `onResize` follows the drag and is
 * called once more with `isDone` when the pointer is let go.
 */
const ColumnResizer: React.FC<{
	label: string;
	width: number;
	min: number;
	onResize: (width: number, isDone: boolean) => void;
}> = (props) => {
	const { label, width, min, onResize } = props;
	const [isDragging, setIsDragging] = React.useState(false);
	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
		e.preventDefault();
		e.stopPropagation();
		const start = e.clientX;
		const target = e.currentTarget;
		target.setPointerCapture(e.pointerId);
		setIsDragging(true);
		document.body.style.cursor = 'col-resize';
		document.body.style.userSelect = 'none';
		let last = width;
		const onMove = (move: PointerEvent): void => {
			last = Math.round(Math.min(COLUMN_MAX, Math.max(min, width + move.clientX - start)));
			onResize(last, false);
		};
		const onUp = (): void => {
			target.removeEventListener('pointermove', onMove);
			target.removeEventListener('pointerup', onUp);
			target.removeEventListener('pointercancel', onUp);
			document.body.style.cursor = '';
			document.body.style.userSelect = '';
			setIsDragging(false);
			onResize(last, true);
		};
		target.addEventListener('pointermove', onMove);
		target.addEventListener('pointerup', onUp);
		target.addEventListener('pointercancel', onUp);
	};
	return (
		<div
			role="separator"
			aria-label={label}
			aria-orientation="vertical"
			aria-valuenow={width}
			data-dragging={isDragging ? '' : undefined}
			onPointerDown={onPointerDown}
			// The click that ends a drag stays off the header's menu
			onClick={(e) => e.stopPropagation()}
			// eslint-disable-next-line design/no-raw-px -- a 5px band to grab, centered on the column edge
			className="after:bg-primary absolute inset-y-0 -right-[3px] z-[3] w-[5px] cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-px after:w-(--w-indicator) after:opacity-0 after:transition-opacity after:duration-150 after:content-[''] hover:after:opacity-100 data-dragging:after:opacity-100"
		/>
	);
};

// Heights before a line is measured: a row's cells are 32px, a group header adds its top padding
const ROW_HEIGHT = 32;
const GROUP_HEIGHT = 44;

/** Room for the rows above or below the rendered ones, so the scroll bar covers the whole table */
const Spacer: React.FC<{ height: number; columns: number }> = (props) => (
	<tr aria-hidden>
		<td colSpan={props.columns} style={{ height: props.height, padding: 0 }} />
	</tr>
);

// Room beyond each side of a table's visible part whose columns render too, so a sideways scroll shows them at once
const COLUMN_OVERSCAN = 480;

/**
 * The columns after the title that are near the visible part of a table scrolling sideways in `ref`, by their
 * widths, so each row renders only those cells and leaves the rest to one empty cell each side. A wide database
 * such as an imported tracker has 25 columns or more, of which a screen shows a few, and rows scrolling in rendered
 * all of them. `update` follows a sideways scroll.
 */
function useShownColumns(
	ref: React.RefObject<HTMLElement | null>,
	titleWidth: number,
	widths: readonly number[]
): { first: number; last: number; update: () => void } {
	const [shown, setShown] = React.useState<{ first: number; last: number } | null>(null);
	const update = useEventCallback((): void => {
		const box = ref.current;
		if (box == null) {
			return;
		}
		const from = box.scrollLeft - COLUMN_OVERSCAN;
		const to = box.scrollLeft + box.clientWidth + COLUMN_OVERSCAN;
		let first = widths.length;
		let last = -1;
		let left = titleWidth;
		widths.forEach((width, i) => {
			if (left + width > from && left < to) {
				first = Math.min(first, i);
				last = i;
			}
			left += width;
		});
		setShown((current) =>
			current?.first === first && current.last === last ? current : { first, last }
		);
	});
	React.useLayoutEffect(() => {
		update();
		const box = ref.current;
		if (box == null) {
			return;
		}
		const observer = new ResizeObserver(update);
		observer.observe(box);
		return () => observer.disconnect();
	}, [ref, update, titleWidth, widths]);
	return { first: shown?.first ?? 0, last: shown?.last ?? widths.length - 1, update };
}

/** The first `width` measured since `key` changed, so the Name column keeps its width while rows change */
function useSettledWidth(key: string, width: number, isMeasured: boolean): number {
	const [settled, setSettled] = React.useState<{ key: string; width: number } | null>(null);
	if (isMeasured && settled?.key !== key) {
		setSettled({ key, width });
	}
	return settled?.key === key ? settled.width : width;
}

let titleContext: CanvasRenderingContext2D | null = null;

/** A row title's width in px, in the medium 14px weight the Name column shows it in */
function measureTitle(text: string): number {
	if (titleContext == null) {
		titleContext = document.createElement('canvas').getContext('2d');
		if (titleContext != null) {
			titleContext.font = `500 14px ${getComputedStyle(document.body).fontFamily}`;
		}
	}
	return titleContext?.measureText(text).width ?? text.length * 8;
}

interface TTableViewProps {
	folder: string;
	/** The fetched rows, those around the part in view */
	page: RowPage;
	/** Every line the table shows, see `rowItems` */
	items: TRowItem[];
	/** Adds a row named `title` in `group`, from its "New page" */
	onCreateIn: (group: RowGroup, title: string) => Promise<void>;
	/** The shown properties, in order */
	columns: TProperty[];
	/** Every property, for the header menus */
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	groupProperty: TProperty | undefined;
	groupName: string;
	onShowRows: (start: number, end: number) => void;
	onToggleGroup: (key: string) => void;
	/** `null` shows the rows without header menus, as an embedded view might */
	controls: TDatabaseControls | null;
	/** Columns whose cells wrap onto more lines, the view's `wrap`, `Name` for the title */
	wrapped: ReadonlySet<string>;
	/** Columns dragged to a width of their own, the view's `widths`, `Name` for the title */
	widths: Readonly<Partial<Record<string, number>>> | null | undefined;
	/** Keeps a column's width after its edge is dragged; `null` where the widths can't be kept */
	onResizeColumn: ((name: string, width: number) => void) | null;
	/** Where the view opens its rows, Notion's "Open pages in", whose icon a hovered row's Open shows */
	openIn: TOpenPagesIn | null | undefined;
	/** Opens a row as its view says, see `useOpenRow` */
	onOpenRow: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	onRename: (row: Row, title: string) => void;
	/** Rows selected from a range, which the selection bar acts on */
	selected: ReadonlySet<string>;
	onSelectRows: (paths: ReadonlySet<string>) => void;
	/** Whether rows show their checkboxes in the gutter left of the table, as on a database's own page */
	hasRowBoxes: boolean;
}

// While the peek moves on, rows other than the peeked one drop their hover fill and Open, their cells still taking
// clicks
const QUIET_HOVER =
	'data-hover-quiet:[&_tbody>tr:not([data-peeked])>td]:bg-base-200! data-hover-quiet:[&_[data-row-open]]:opacity-0!';

// The row open in the peek, tinted like Notion's
const PEEKED = '[&>td]:bg-[color:color-mix(in_oklch,var(--primary)_7%,var(--base-200))]';

// Cells in a range and rows selected, tinted like Notion's
const IN_RANGE = 'bg-[color:color-mix(in_oklch,var(--primary)_10%,var(--base-200))]!';
const ROW_SELECTED = '[&>td]:bg-[color:color-mix(in_oklch,var(--primary)_10%,var(--base-200))]!';

/** Cells as the table's row lines and columns, top to bottom and left to right */
interface TArea {
	top: number;
	bottom: number;
	left: number;
	right: number;
}

function isInArea(at: number, area: { top: number; bottom: number }): boolean {
	return at >= area.top && at <= area.bottom;
}

const SELECTED = 'shadow-[inset_0_0_0_1.5px_color-mix(in_oklch,var(--primary)_60%,transparent)]';

/** One row; only rows whose cursor or editor changes render again, so moving stays quick in big tables */
const TableRow: React.FC<TTableRowProps> = React.memo((props) => {
	const {
		line,
		measureRef,
		folder,
		row,
		columns,
		firstColumn,
		lastColumn,
		isLocked,
		isPeeked,
		openAs,
		wrapped,
		cursorColumn,
		rangeColumns,
		fillColumn,
		onFillStart,
		isSelected,
		editing,
		onSelect,
		onStartEditing,
		onStopEditing,
		onSetValue,
		onRename,
		onOpen
	} = props;
	// The columns near the visible part, and always the selected cell's, so a move or an edit finds it
	const selected = (editing?.column ?? cursorColumn ?? 0) - 1;
	const from = selected >= 0 ? Math.min(firstColumn, selected) : firstColumn;
	const to = Math.max(lastColumn, selected);
	const [rangeLeft, rangeRight] =
		rangeColumns == null ? [-1, -2] : rangeColumns.split(':').map(Number);
	const cell = (column: number): string =>
		cn(
			// Clear of the sticky header when the cursor scrolls a cell into view
			'h-8 scroll-mt-9 p-0',
			column > 0 && COLUMN_DIVIDER,
			(editing?.column === column || cursorColumn === column) && SELECTED,
			column >= (rangeLeft ?? -1) && column <= (rangeRight ?? -2) && IN_RANGE,
			fillColumn === column && 'relative'
		);
	// Shift-click spans a range instead of editing or opening, as in a spreadsheet
	const onPress = (column: number) => (e: React.PointerEvent) => {
		// Never the browser's text selection across the rows
		if (e.shiftKey) {
			e.preventDefault();
		}
		onSelect({ path: row.path, column }, e.shiftKey);
	};
	const keepShiftClick = (e: React.MouseEvent): void => {
		if (e.shiftKey) {
			e.preventDefault();
			e.stopPropagation();
		}
	};

	return (
		<tr
			ref={measureRef}
			data-index={line}
			data-row-path={row.path}
			data-peeked={isPeeked ? '' : undefined}
			aria-selected={isSelected}
			className={cn(BODY_ROW, isPeeked && PEEKED, isSelected && ROW_SELECTED)}
		>
			<td
				data-cell={`${row.path}:0`}
				className={cn(cell(0), PINNED)}
				onPointerDown={onPress(0)}
				onClickCapture={keepShiftClick}
			>
				{editing?.column === 0 ? (
					<div className="px-2">
						<TitleEditor
							title={row.title}
							initialText={editing.initialText}
							onCommit={(title) => {
								onStopEditing();
								if (title != null) {
									onRename(row, title);
								}
							}}
						/>
					</div>
				) : (
					<>
						<div
							className={cn(
								'flex items-center pr-4 pl-2',
								wrapped.has(TITLE) ? 'min-h-8 py-1.5' : cn('h-8', FADE)
							)}
						>
							<button
								type="button"
								tabIndex={-1}
								data-row-title=""
								onClick={(e) => onOpen(row.path, e)}
								className={cn(
									'text-base-content flex items-center gap-1.5 text-left font-medium',
									!wrapped.has(TITLE) && 'whitespace-nowrap'
								)}
							>
								<ShownTitle path={row.path} />
								{isLocked ? (
									<BotIcon
										aria-label="Changed outside Kioku"
										className="text-accent size-3.5 shrink-0"
									>
										<title>Changed outside Kioku. Review the change to edit this row again.</title>
									</BotIcon>
								) : null}
							</button>
						</div>
						{/* Notion's Open on the hovered row's title */}
						<Button
							variant="solid"
							size="xs"
							tabIndex={-1}
							data-row-open={openAs.mode}
							title={`Open in ${openAs.label.toLowerCase()}`}
							onClick={(e) => onOpen(row.path, e)}
							className="text-muted text-2xs absolute top-1/2 right-1.5 h-5 -translate-y-1/2 gap-1 px-1.5 opacity-0 transition-opacity duration-100 group-hover:opacity-100"
						>
							<openAs.icon />
							Open
						</Button>
					</>
				)}
			</td>
			{from > 0 ? <td colSpan={from} className={COLUMN_DIVIDER} /> : null}
			{columns.slice(from, to + 1).map((property, at) => {
				const column = from + at + 1;
				const isEditing = editing?.column === column;
				const isWrapped = wrapped.has(property.name);
				const fades = !isEditing && !isWrapped && !NO_FADE.has(property.type);
				return (
					<td
						key={property.name}
						data-cell={`${row.path}:${column}`}
						className={cell(column)}
						onPointerDown={onPress(column)}
						onClickCapture={keepShiftClick}
					>
						<PropertyField
							property={property}
							value={row.properties[property.name]}
							row={{ folder, path: row.path }}
							variant="cell"
							isWrapped={isWrapped}
							readOnly={isLocked}
							isEditing={isEditing}
							initialText={isEditing ? editing.initialText : null}
							onEditingChange={(next) =>
								next ? onStartEditing({ path: row.path, column }, null) : onStopEditing()
							}
							onChange={(value) => onSetValue(row, property.name, value)}
							className={cn(
								'pl-2',
								isWrapped && !isEditing ? 'min-h-8 py-1.5' : 'h-8',
								fades ? cn(FADE, 'pr-4') : 'overflow-hidden pr-2',
								!COMPUTED_TYPES.has(property.type) && 'cursor-text',
								property.type === 'number' && 'justify-end'
							)}
						/>
						{fillColumn === column ? (
							// Notion's handle: a small ring on the corner, dragged to fill the cells below or to the right
							<span
								aria-hidden
								data-fill-handle=""
								onPointerDown={onFillStart}
								className="border-primary bg-base-100 absolute -right-1.25 -bottom-1.25 z-[3] size-2.25 cursor-crosshair rounded-full border-2"
							/>
						) : null}
					</td>
				);
			})}
			{to < columns.length - 1 ? (
				<td colSpan={columns.length - 1 - to} className={COLUMN_DIVIDER} />
			) : null}
			<td className={COLUMN_DIVIDER} />
		</tr>
	);
});

interface TTableRowProps {
	/** The row's place among the table's lines, which the virtualizer measures it by */
	line: number;
	measureRef: (element: HTMLTableRowElement | null) => void;
	folder: string;
	row: Row;
	columns: TProperty[];
	/** The first and last of `columns` near the visible part, the only ones whose cells render */
	firstColumn: number;
	lastColumn: number;
	/** The row changed outside Kioku and waits for review, so its cells don't edit */
	isLocked: boolean;
	/** The row shows in the peek, so it is marked like Notion's */
	isPeeked: boolean;
	/** Where Open opens the row, whose icon it shows */
	openAs: TOpenMode;
	wrapped: ReadonlySet<string>;
	cursorColumn: number | null;
	/** The columns of a range across this row, as `left:right`, so the row renders again only when it changes */
	rangeColumns: string | null;
	/** The column whose cell holds the fill handle, on the range's bottom row */
	fillColumn: number | null;
	onFillStart: (event: React.PointerEvent) => void;
	isSelected: boolean;
	editing: TEditing | null;
	onSelect: (cell: TCell, isExtending: boolean) => void;
	onStartEditing: (cell: TCell, initialText: string | null) => void;
	onStopEditing: () => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	onRename: (row: Row, title: string) => void;
	onOpen: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
}

/** Renames the row's page; Enter, Escape and leaving save what was typed, as Notion's do */
const TitleEditor: React.FC<{
	title: string;
	initialText: string | null;
	onCommit: (title: string | null) => void;
}> = (props) => {
	const { title, initialText, onCommit } = props;
	const [draft, setDraft] = React.useState(initialText ?? title);
	const doneRef = React.useRef(false);
	const commit = (): void => {
		if (doneRef.current) {
			return;
		}
		doneRef.current = true;
		const next = draft.trim();
		onCommit(next === '' || next === title ? null : next);
	};
	return (
		<input
			autoFocus
			value={draft}
			aria-label="Page title"
			onChange={(e) => setDraft(e.target.value)}
			onFocus={(e) => {
				if (initialText == null) {
					e.currentTarget.select();
				}
			}}
			onBlur={commit}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter' || e.key === 'Escape') {
					commit();
				}
			}}
			className="text-base-content h-8 w-full bg-transparent text-sm font-medium outline-none"
		/>
	);
};
