import { useCompute, useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { flushSync } from 'react-dom';
import {
	Button,
	Checkbox,
	ChevronDownIcon,
	DragHandle,
	DROP_LINE,
	Menu,
	MenuContent,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger
} from '@/components';
import {
	commands,
	type Row,
	type RowGroup,
	type RowPage,
	type RowQuery,
	type Total
} from '@/environment';
import { useScrollEdges } from '@/hooks';
import { cn } from '@/lib';
import { writeClipboard } from '../../../editor';
import {
	moveToTrash,
	nodeOf,
	openMode,
	PageIcon,
	ShownTitle,
	useWorkspace,
	type TOpenMode,
	type TOpenPagesIn
} from '../../../workspace';
import {
	calculatedText,
	calculationNamed,
	calculationsFor,
	isComputedType,
	TITLE,
	withCalculation,
	type TCalculationFunction,
	type TDatabaseSchema,
	type TProperty
} from '../../database';
import { PropertyField } from '../../properties/PropertyField';
import {
	AddPropertyButton,
	ColumnHeader,
	RollupSetup,
	type TDatabaseControls,
	type TViews
} from '../../properties/PropertyMenu';
import { GroupHeader } from '../../rows/GroupHeader';
import { NewRow } from '../../rows/NewRow';
import { isMovableGroup, movedValue } from '../../rows/row-order';
import {
	groupKeyAt,
	groupSpanAt,
	rowAt,
	rowDropAt,
	rowIndex,
	type TRowDropAt,
	type TRowItem
} from '../../rows/row-window';
import { groupLabel } from '../../rows/rows';
import type { TRowDrop, TRowOrder } from '../../rows/use-row-order';
import { useShownRows, useVirtualRows } from '../../rows/use-virtual-rows';
import { usePointerDrag } from '../../use-pointer-drag';
import { columnWidth, END_CELL, nameWidth } from './column-widths';
import { SelectionBar } from './SelectionBar';
import { TableGridCx, type TCell, type TCellWrite, type TEditing } from './TableGridCx';

// Notion's lines: a hairline under and right of every body cell, the last row's too, so the rows are a grid open at
// its sides, and a cell's edges are there to aim at
const CELL_LINE = 'border-base-content/9 border-r';
/*
 * The table's fill: what it sits on, the page's panel or the background of a callout or colored block around it, as
 * Notion draws a table without a fill of its own, so one inside a callout doesn't stand out. Its cells paint it rather
 * than nothing, opaque so the pinned Name column and the sticky header cover what scrolls under them.
 */
const TABLE_FILL = '[--table-fill:var(--content-background,var(--base-200))]';
// The table's text is page content at Notion's 14px, its values too, which are the app's 13px elsewhere
const TABLE_TEXT =
	'text-(length:--content-table) [font-weight:var(--content-weight)] [--value-text:var(--content-table)]';
/*
 * Whether a database's table has an outline: the Markdown table's rounded hairline frame around it, or none, as
 * Notion's database tables, ruled inside and open at their sides, with no line above the header and none under
 * "New page". Notion's is the one shipped; this is the one place that chooses.
 */
const IS_OUTLINED = false;
// The header is the table's top band, uncolored as Notion's is, without column lines and with one hairline under it
const HEADER_ROW =
	'text-muted text-left [&>th]:bg-(--table-fill) [&>th]:border-base-content/9 [&>th]:border-b';
/*
 * The outline is drawn in three parts so the selection bar above the header stays outside it: the header's band at
 * its top, the rows between its sides, and the foot, "New page" and the calculations, under them. It goes around the
 * parts that scroll sideways, so their fade leaves it whole. A full-page database's table meets the edge of the area
 * that scrolls, open and square there, as Notion's. Either way the view's toolbar draws no line under its tabs, see
 * `hasTopLine`; a frame keeps a little room below the tabs.
 */
const FRAME_SIDES = IS_OUTLINED
	? 'border-base-content/13 border-x-[0.5px] group-data-break-out/content:border-r-0'
	: '';
const FRAME_TOP = IS_OUTLINED
	? cn(
			FRAME_SIDES,
			'mt-1 overflow-hidden rounded-t-(--radius-card) border-t-[0.5px] group-data-break-out/content:rounded-tr-none'
		)
	: '';
const FRAME_END = IS_OUTLINED
	? cn(
			FRAME_SIDES,
			'overflow-hidden rounded-b-(--radius-card) border-b-[0.5px] group-data-break-out/content:rounded-br-none'
		)
	: '';
// A row's cells on the table's fill, opaque as it is, and without a hover fill, as Notion's
const BODY_ROW = 'group [&>td]:bg-(--table-fill) [&>td]:border-base-content/9 [&>td]:border-b';
// Name stays in place while the other columns scroll sideways, with a hairline and a soft shadow at its edge
// once something is under it
const PINNED =
	'sticky left-0 z-[1] group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.16)] dark:group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.5)]';
// Long values run into the cell's right padding and fade out there, like titles elsewhere, instead of clipping
const FADE = 'overflow-hidden mask-fade-r';
// Types whose cells end in a button or align right, so they keep an ellipsis
const NO_FADE = new Set(['url', 'email', 'phone', 'number', 'checkbox']);

/**
 * Rows as a table, one column per shown property. Cells edit in place like Notion: click or Enter edits,
 * arrow keys and Tab move between cells, Escape leaves, and typing on a text cell starts editing with that key.
 * Like a spreadsheet, Shift with the arrows or a click spans a range of cells, Backspace clears them, and ⌘C and ⌘V
 * copy and paste them as tab-separated text. Escape on a range selects its rows, for the selection bar's actions.
 * What each of these does to the cells is `TableGridCx`'s; this draws the grid and hands it the keys and pointer.
 * Only the rows near the visible part render, so a table of thousands scrolls like a short one.
 */
export const TableView: React.FC<TTableViewProps> = (props) => {
	const {
		folder,
		query,
		page,
		items,
		columns,
		properties,
		schemas,
		groupProperty,
		groupName,
		subGroupProperty,
		subGroupName,
		controls,
		wrapped,
		widths,
		onResizeColumn,
		openIn,
		onOpenRow,
		onRowMenu,
		rowOrder,
		onShowRows,
		onToggleGroup,
		onSetValue,
		onRename,
		selected,
		onSelectRows,
		hasRowBoxes,
		onCreateIn,
		newPage,
		foot
	} = props;
	const workspace = useWorkspace();
	// The hidden field a paste goes to, since WebKit pastes only where text can be typed
	const pasteRef = React.useRef<HTMLTextAreaElement>(null);
	// The grid: the header and the rows, which take the keys
	const boxRef = React.useRef<HTMLDivElement>(null);
	// The rows' sideways scrolling, which the header follows
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const headRef = React.useRef<HTMLDivElement>(null);
	// The calculations under "New page", which follow it too
	const calcRef = React.useRef<HTMLDivElement>(null);
	const [grid] = React.useState(() => new TableGridCx());
	React.useEffect(
		() =>
			grid.mount({
				focus: () => boxRef.current?.focus({ preventScroll: true }),
				focusPaste: () => pasteRef.current?.focus({ preventScroll: true }),
				copy: (text, html) => {
					void writeClipboard(text, html).catch((error: unknown) => console.error(error));
				}
			}),
		[grid]
	);
	// Writes several cells as one step for ⌘Z
	const setValues = (writes: TCellWrite[]): void => {
		void workspace.history.joined(async () => {
			for (const [row, name, value] of writes) {
				onSetValue(row, name, value);
			}
		});
	};
	const trash = (paths: string[]): void => {
		void moveToTrash(workspace, ...paths.map((path) => nodeOf(workspace, path)));
	};
	// The grid reads what this render shows, so its keys and clicks act on the rows and columns on screen
	grid.sync({
		page,
		items,
		columns,
		selected,
		onSetValue,
		onSetValues: setValues,
		onRename,
		onSelectRows,
		onTrash: trash,
		onOpen: (path) => onOpenRow(path),
		canSetUp: controls != null
	});
	// A rollup's setup over its cell, where the database can be changed
	const setupOf = React.useCallback(
		(property: TProperty): React.ReactNode =>
			controls == null || property.type !== 'rollup' ? undefined : (
				<RollupSetup
					property={property}
					properties={properties}
					schemas={schemas}
					editSchema={controls.editSchema}
				/>
			),
		[controls, properties, schemas]
	);
	const cursor = useFeatureState(grid.$cursor);
	const editing = useFeatureState(grid.$editing);
	// Read so the range renders again when its far corner moves
	useFeatureState(grid.$rangeEnd);

	const virtual = useVirtualRows(boxRef, items.length, (i) =>
		items[i]?.kind === 'group' ? GROUP_HEIGHT : ROW_HEIGHT
	);
	useShownRows(virtual.items, items, onShowRows);
	const { rowLines } = grid;

	// Columns take their type's width and Name fits the titles first fetched, then keeps its width, as Notion's
	// columns do, rather than shifting while rows scroll into view or a sort brings others. A table wider than its
	// place, also in a page's column, scrolls sideways with every column, like Notion's inline tables.
	const isViewBlock = controls == null;
	const fetchedWidth = React.useMemo(
		() =>
			nameWidth(
				page.rows.map((row) => workspace.tree.pageTitle(row.path)),
				measureTitle
			),
		[page.rows, workspace.tree]
	);
	const settledTitle = useSettledWidth(folder, fetchedWidth, page.rows.length > 0);
	// At least as wide as the header's icon and 14px name with their padding, so a name such as Start never cuts off
	const naturalWidths = React.useMemo(
		() =>
			columns.map((property) =>
				Math.max(
					columnWidth(property.type),
					Math.min(220, Math.ceil(measureTitle(property.name)) + HEADER_ROOM)
				)
			),
		[columns]
	);
	// A column dragged to a width keeps it, in the view; the one being dragged follows the pointer
	const [dragged, setDragged] = React.useState<{ name: string; width: number } | null>(null);
	const titleWidth = dragged?.name === TITLE ? dragged.width : (widths?.[TITLE] ?? settledTitle);
	const allWidths = React.useMemo(
		() =>
			columns.map((property, i) =>
				dragged?.name === property.name
					? dragged.width
					: (widths?.[property.name] ?? naturalWidths[i] ?? 0)
			),
		[columns, naturalWidths, widths, dragged]
	);
	const resizeColumn = useEventCallback((name: string, width: number, isDone: boolean): void => {
		if (!isDone) {
			setDragged({ name, width });
			return;
		}
		setDragged(null);
		const at = columns.findIndex((p) => p.name === name);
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
	const tableWidth = allWidths.reduce((sum, w) => sum + w, titleWidth) + END_CELL;
	const shownColumns = useShownColumns(scrollRef, titleWidth, allWidths);
	const cursorLine = cursor == null ? -1 : grid.lineOf(cursor.path);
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
	const peeked = useCompute(workspace.$peek, (peek) => peek?.path ?? null);
	// Once the peek moves to another row, by ↑ and ↓ in it, the row under the still pointer loses its hover and Open
	// until the pointer moves, so only the peeked row looks chosen
	const [movedFor, setMovedFor] = React.useState<string | null>(null);
	const isHoverQuiet = peeked != null && movedFor !== peeked;

	const area = grid.area();
	const isRange = grid.isRange();
	const fillCorner = grid.fillCorner();

	// The fill handle's drag, following the cell under the pointer, see `TableGridCx.startFill`
	const startFill = useEventCallback((event: React.PointerEvent): void => {
		if (event.button !== 0 || !grid.startFill()) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const onMove = (e: PointerEvent): void => {
			const found = document
				.elementFromPoint(e.clientX, e.clientY)
				?.closest<HTMLElement>('[data-cell]')?.dataset['cell'];
			if (found != null) {
				const split = found.lastIndexOf(':');
				grid.fillTo({ path: found.slice(0, split), column: Number(found.slice(split + 1)) });
			}
		};
		const onUp = (): void => {
			window.removeEventListener('pointermove', onMove);
			grid.endFill();
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp, { once: true });
	});

	// Notion's row checkboxes, in the gutter left of the table: a hovered row's, and every row's while some are ticked.
	// They tick rows into the selection the floating bar acts on; Shift-click ticks every row from the one ticked last.
	const canTick = hasRowBoxes;
	const [hoveredRow, setHoveredRow] = React.useState<string | null>(null);
	const firstLine = virtual.items[0];
	const gutterRows = virtual.items.flatMap((line) => {
		const row = grid.rowOfLine(line.index);
		return row == null || firstLine == null
			? []
			: [{ row, top: virtual.before + line.start - firstLine.start, height: line.size }];
	});

	// MARK: - Dragging rows

	/*
	 * Notion's ⋮⋮ beside a hovered row drags it, with the other selected rows when it is one of them, and a click on it
	 * opens the row's menu. A drop line shows where they land; the drop writes the view's order (`useRowOrder`) and,
	 * in another group, gives them its value, as a board's card gets its column's.
	 */
	const canDrag = rowOrder.canOrder;
	const rowsRef = React.useRef<HTMLDivElement>(null);
	const [dropLine, setDropLine] = React.useState<number | null>(null);
	const drag = usePointerDrag<TCarried>({
		isStartedOnItself: true,
		onMove: (item, _x, y) => setDropLine(dropAt(item, y)?.top ?? null),
		onDrop: (item, _x, y) => {
			setDropLine(null);
			const at = dropAt(item, y);
			if (at != null) {
				dropRows(item.rows, at.target);
			}
		},
		onCancel: () => setDropLine(null)
	});

	// The rows a press on the row's handle carries: the selected ones in their order when it is one of them
	const carriedRows = (row: Row): Row[] =>
		selected.has(row.path) ? page.rows.filter((r) => selected.has(r.path)) : [row];

	/** The line between rows nearest the pointer's height, where a drop would land, `null` where nothing can */
	const dropAt = (item: TCarried, y: number): { top: number; target: TRowDropAt } | null => {
		const box = rowsRef.current;
		const table = scrollRef.current;
		if (box == null || table == null) {
			return null;
		}
		const lines = [...table.querySelectorAll<HTMLElement>('tbody > tr[data-index]')];
		const next = lines.find((tr) => {
			const rect = tr.getBoundingClientRect();
			return y < rect.top + rect.height / 2;
		});
		const last = lines.at(-1);
		if (last == null) {
			return null;
		}
		const line = Number((next ?? last).dataset['index']) + (next == null ? 1 : 0);
		const edge =
			next == null ? last.getBoundingClientRect().bottom : next.getBoundingClientRect().top;
		const target = rowDropAt(items, page.groups, page.matching, line);
		if (target == null) {
			return null;
		}
		const isWithin = item.rows.every(
			(row) => groupKeyAt(page.groups, rowIndex(page, row.path)) === target.key
		);
		// The line shows only where the rows would move to
		const own = item.rows.length === 1 ? grid.lineOf(item.rows[0]?.path ?? '') : -1;
		const isInPlace = isWithin && own >= 0 && (line === own || line === own + 1);
		// Into another group or sub-group, the rows take its values, which each property must allow
		const canMove = item.rows.every((row) => {
			const from = groupSpanAt(page.groups, rowIndex(page, row.path));
			const isOtherGroup = from?.group.value !== target.group?.value;
			const isOtherSub = from?.sub?.value !== target.sub?.value;
			return (
				(!isOtherGroup || isMovableGroup(groupProperty)) &&
				(!isOtherSub || isMovableGroup(subGroupProperty))
			);
		});
		if (isInPlace || (!isWithin && !canMove)) {
			return null;
		}
		return { top: edge - box.getBoundingClientRect().top, target };
	};

	const dropRows = (rows: Row[], target: TRowDropAt): void => {
		const fetchedEnd = page.offset + page.rows.length;
		const from = Math.max(target.start, page.offset);
		const run = {
			titles: page.rows
				.slice(from - page.offset, Math.min(target.end, fetchedEnd) - page.offset)
				.map((row) => row.title),
			isFromStart: page.offset <= target.start,
			isToEnd: fetchedEnd >= target.end
		};
		const drop: TRowDrop = {
			moved: rows.map((row) => row.title),
			run,
			at: Math.max(0, Math.min(run.titles.length, target.before - from)),
			// The rows from the first through those fetched, read again, as a scrolled table holds only its window
			widen: async () => {
				const wide = await commands.queryRows(workspace.root, {
					...query,
					offset: 0,
					limit: fetchedEnd
				});
				const titles = wide.rows.map((row) => row.title);
				const end = Math.min(target.end, titles.length);
				return {
					titles,
					run: {
						titles: titles.slice(target.start, end),
						isFromStart: true,
						isToEnd: end >= target.end
					},
					at: target.before - target.start
				};
			}
		};
		const moving = rows.filter(
			(row) => groupKeyAt(page.groups, rowIndex(page, row.path)) !== target.key
		);
		// Within a sorted group the drop asks to remove the sort; into another group it only gives the group's value
		if (rowOrder.isSorted && !moving.length) {
			rowOrder.place(drop);
			return;
		}
		// The rows' values and the order, which the view saves a moment later, undo as one
		workspace.history.joinNext();
		for (const row of moving) {
			const from = groupSpanAt(page.groups, rowIndex(page, row.path));
			const fromGroup = from?.group.value ?? null;
			const toGroup = target.group?.value ?? null;
			if (isMovableGroup(groupProperty) && fromGroup !== toGroup) {
				const value = row.properties[groupName];
				onSetValue(row, groupName, movedValue(groupProperty, value, fromGroup, toGroup));
			}
			const fromSub = from?.sub?.value ?? null;
			const toSub = target.sub?.value ?? null;
			if (target.sub != null && isMovableGroup(subGroupProperty) && fromSub !== toSub) {
				const value = row.properties[subGroupName];
				onSetValue(row, subGroupName, movedValue(subGroupProperty, value, fromSub, toSub));
			}
		}
		if (!rowOrder.isSorted) {
			rowOrder.place(drop);
		}
	};

	// A click on the handle selects its row, unless it is among the selected, and opens their menu below it
	const openRowMenu = (row: Row, handle: HTMLElement): void => {
		if (drag.wasDropped()) {
			return;
		}
		const rows = carriedRows(row);
		if (!selected.has(row.path)) {
			onSelectRows(new Set([row.path]));
		}
		const rect = handle.getBoundingClientRect();
		onRowMenu(
			rows.map((r) => r.path),
			rect.left,
			rect.bottom
		);
	};

	const selectCell = useEventCallback((cell: TCell, isExtending: boolean): void =>
		grid.select(cell, isExtending)
	);
	const startEditing = useEventCallback((cell: TCell, initialText: string | null): void =>
		grid.startEditing(cell, initialText)
	);
	const stopEditing = useEventCallback((): void => {
		// Ended with Enter, Escape or Tab: back to the table at once, so the next key already moves. Waiting a
		// frame lost the keys of anyone typing ahead.
		if (grid.takeEndedByKey()) {
			// The editor must be gone before the table takes focus, or its blur would commit a second time
			// eslint-disable-next-line @eslint-react/dom-no-flush-sync
			flushSync(() => grid.stopEditing());
			boxRef.current?.focus({ preventScroll: true });
			return;
		}
		grid.stopEditing();
		// Ended by a click: back to the table unless the click went to something else
		requestAnimationFrame(() => {
			if (document.activeElement == null || document.activeElement === document.body) {
				boxRef.current?.focus({ preventScroll: true });
			}
		});
	});

	const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		// Keys in an editor, also one in a popover, which React passes up the tree
		if (event.target === event.currentTarget && grid.key(event)) {
			event.preventDefault();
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

	// A wheel's sideways part over the header or the calculations scrolls the rows, which they follow
	const forwardWheel = (e: React.WheelEvent): void => {
		if (scrollRef.current != null && e.deltaX !== 0) {
			scrollRef.current.scrollLeft += e.deltaX;
		}
	};

	return (
		<>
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
					grid.paste(e.clipboardData.getData('text/plain'));
					boxRef.current?.focus({ preventScroll: true });
				}}
				// Editors, also those in popovers, pass their keys up the React tree first
				onKeyDownCapture={(e) => {
					grid.noteKey(e.key);
				}}
				onBlur={(e) => {
					if (!e.currentTarget.contains(e.relatedTarget)) {
						grid.blur();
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
					TABLE_FILL,
					TABLE_TEXT,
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
					className="group/head sticky top-0 z-[2] mb-11.25 bg-(--table-fill)"
					onPointerEnter={() => setHoveredRow(null)}
				>
					{canTick ? (
						<div
							className={cn(
								'absolute bottom-0 -left-8 flex h-9 w-8 items-center justify-center',
								selected.size === 0 && 'opacity-0 group-hover/head:opacity-100'
							)}
						>
							<Checkbox
								aria-label="Select all"
								checked={selected.size > 0 && selected.size >= page.rows.length}
								indeterminate={selected.size > 0 && selected.size < page.rows.length}
								onClick={(e) => {
									e.preventDefault();
									grid.tickAll();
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
							onTrash={() => grid.trashSelected()}
							onClear={() => onSelectRows(new Set())}
						/>
					) : null}
					<div className={FRAME_TOP}>
						<div
							ref={headRef}
							data-overflow-end={edges['data-overflow-end']}
							onWheel={forwardWheel}
							className="scroll-fade-x overflow-hidden"
						>
							<table style={tableStyle} className="table-fixed border-separate border-spacing-0">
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
					ref={rowsRef}
					className={cn('relative -mt-11.25', FRAME_SIDES)}
					onPointerOver={(e) => {
						const tr = (e.target as Element).closest<HTMLElement>('tr[data-row-path]');
						if (tr != null) {
							setHoveredRow(tr.dataset['rowPath'] ?? null);
						}
					}}
					onPointerLeave={() => setHoveredRow(null)}
				>
					{/*
					 * The gutter left of the rows, as Notion's: a hovered row's ⋮⋮, 54px left of it, then its checkbox where the
					 * table has them. A view block has only the handle, beside the rows, its left being the page's margin.
					 */}
					{canTick || canDrag ? (
						<div className={cn('absolute top-0', canTick ? '-left-13.5 w-13.5' : '-left-6 w-6')}>
							{gutterRows.map(({ row, top, height }) => (
								<div
									key={row.path}
									style={{ top, height }}
									className="absolute inset-x-0"
									onPointerEnter={() => setHoveredRow(row.path)}
								>
									{canDrag && hoveredRow === row.path && drag.dragging == null ? (
										<DragHandle
											className="absolute top-1.5 left-0"
											onPointerDown={(e) => drag.start({ rows: carriedRows(row) }, e)}
											onClick={(e) => openRowMenu(row, e.currentTarget)}
											onContextMenu={(e) => {
												e.preventDefault();
												openRowMenu(row, e.currentTarget);
											}}
										/>
									) : null}
									{canTick && (selected.size > 0 || hoveredRow === row.path) ? (
										<div className="absolute inset-y-0 right-0 flex w-8 items-center justify-center">
											<Checkbox
												aria-label={`Select ${workspace.tree.pageTitle(row.path)}`}
												checked={selected.has(row.path)}
												onClick={(e) => {
													e.preventDefault();
													grid.tick(row.path, e.shiftKey);
												}}
											/>
										</div>
									) : null}
								</div>
							))}
						</div>
					) : null}
					{dropLine != null ? (
						<div
							aria-hidden
							data-drop-line=""
							style={{ top: dropLine }}
							className={cn(DROP_LINE, 'absolute inset-x-0 z-[1] -translate-y-1/2')}
						/>
					) : null}
					{drag.dragging != null ? (
						<CarriedRows
							from={scrollRef}
							rows={drag.dragging.item.rows}
							x={drag.dragging.x}
							y={drag.dragging.y}
						/>
					) : null}
					<div
						ref={scrollRef}
						data-slot="table-scroll"
						onScroll={(e) => {
							for (const follower of [headRef.current, calcRef.current]) {
								if (follower != null) {
									follower.scrollLeft = e.currentTarget.scrollLeft;
								}
							}
							shownColumns.update();
						}}
						// The right edge fades while more columns are out of view, like lists elsewhere; the pinned Name column
						// covers the start. In a page the scroll bar shows on hover, like Notion's.
						data-overflow-end={edges['data-overflow-end']}
						className={cn('scroll-fade-x overflow-x-auto', isViewBlock && 'scrollbar-x')}
					>
						<table style={tableStyle} className="table-fixed border-separate border-spacing-0">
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
										// A sub-group's header sits one step in, under its group's, without its fill
										const isSub = item.parent != null;
										return (
											<tr key={item.key} ref={virtualizer.measureElement} data-index={line.index}>
												<th
													colSpan={columnCount + 1}
													scope="colgroup"
													className={cn('p-0 pt-2 text-left font-normal', isSub && 'pl-5')}
												>
													<GroupHeader
														group={item.group}
														property={isSub ? subGroupProperty : groupProperty}
														name={isSub ? subGroupName : groupName}
														isCollapsed={item.isCollapsed}
														onToggle={() => onToggleGroup(item.key)}
														className={cn(
															'mb-0.5 w-full rounded-(--radius-card)',
															isSub
																? 'hover:bg-base-content/5'
																: 'bg-base-content/4 hover:bg-base-content/8'
														)}
													/>
												</th>
											</tr>
										);
									}
									if (item.kind === 'new') {
										const label =
											item.sub == null
												? groupLabel(item.group.value, groupName)
												: groupLabel(item.sub.value, subGroupName);
										return (
											<tr key={item.key} ref={virtualizer.measureElement} data-index={line.index}>
												<td colSpan={columnCount + 1} className="p-0">
													<div className="flex h-9 items-center px-2">
														<NewRow
															variant="button"
															label={`New page in ${label}`}
															onCreate={(title) => onCreateIn(item.group, title, item.sub ?? null)}
														/>
													</div>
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
												<td colSpan={columnCount + 1} className="h-9" />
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
											setupOf={setupOf}
											isPeeked={peeked === row.path}
											openAs={openMode(openIn)}
											onOpen={onOpenRow}
										/>
									);
								})}
								{virtual.after > 0 ? (
									<Spacer height={virtual.after} columns={columnCount + 1} />
								) : null}
								{newPage === 'first-row' ? (
									<EmptyRows columns={columns} onCreate={(title) => onCreateIn(null, title)} />
								) : null}
							</tbody>
						</table>
					</div>
				</div>
			</div>
			{rowOrder.dialog}
			{/* Under the rows, as Notion's: why none match, Load more, "New page", then the calculations */}
			<div
				// Its Name cell shows the pinned column's shadow too while the rows are scrolled sideways
				data-scrolled={edges['data-overflow-start']}
				className={cn('group/grid', TABLE_FILL, TABLE_TEXT, FRAME_END)}
			>
				{foot}
				{newPage === 'button' ? (
					// Notion's small button in a row's height, with no line under it
					<div className="flex h-9 items-center px-2">
						<NewRow variant="button" onCreate={(title) => onCreateIn(null, title)} />
					</div>
				) : null}
				<TableFoot
					scrollRef={calcRef}
					onWheel={forwardWheel}
					totals={page.totals}
					columns={columns}
					colgroup={colgroup}
					tableStyle={tableStyle}
					views={controls?.views ?? null}
				/>
			</div>
		</>
	);
};

/** Rows a press on a handle carries */
interface TCarried {
	rows: Row[];
}

/**
 * The rows being dragged, as Notion's faded copy under the pointer: those on screen, cloned from the table in `from`
 * with its columns' widths and sideways scroll, kept where the pointer took them
 */
const CarriedRows: React.FC<{
	from: React.RefObject<HTMLElement | null>;
	rows: Row[];
	x: number;
	y: number;
}> = (props) => {
	const { from, rows, x, y } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	// The rows as they are when the drag starts, and where the pointer took them
	const [start] = React.useState(() => {
		const shown = rows.flatMap(
			(row) =>
				from.current?.querySelector<HTMLElement>(`tr[data-row-path="${CSS.escape(row.path)}"]`) ??
				[]
		);
		const table = shown[0]?.closest('table');
		const scroll = table?.parentElement;
		const top = shown[0]?.getBoundingClientRect().top;
		if (table == null || scroll == null || top == null) {
			return null;
		}
		const left = scroll.getBoundingClientRect().left;
		return { shown, table, scroll, dx: x - left, dy: y - top, width: scroll.clientWidth };
	});
	React.useLayoutEffect(() => {
		const box = ref.current;
		if (box == null || start == null) {
			return;
		}
		const { shown, table, scroll } = start;
		const copy = table.cloneNode(false) as HTMLTableElement;
		const colgroup = table.querySelector('colgroup');
		if (colgroup != null) {
			copy.append(colgroup.cloneNode(true));
		}
		const body = document.createElement('tbody');
		body.append(...shown.map((tr) => tr.cloneNode(true)));
		copy.append(body);
		copy.style.marginLeft = `${-scroll.scrollLeft}px`;
		box.replaceChildren(copy);
		return () => box.replaceChildren();
	}, [start]);
	if (start == null) {
		return null;
	}
	return (
		<div
			ref={ref}
			aria-hidden
			style={{ left: x - start.dx, top: y - start.dy, width: start.width }}
			className="pointer-events-none fixed z-(--z-drag) overflow-hidden opacity-40"
		/>
	);
};

/**
 * Notion's calculation row under "New page": under each column its Calculate, such as "SUM 42", worked out over every
 * matching row, so it holds while only the rows in view are fetched. Like Notion's, it shows only once some column
 * calculates, picked from the column's menu, and then always, with a line along its top. Where the view can be
 * changed, a column without one shows "Calculate" while the pointer is over its cell, and it and a shown calculation
 * open the list to pick one or None. It is a table of its own that follows the rows' sideways scrolling, as the
 * header does, since "New page" sits between them.
 */
const TableFoot: React.FC<{
	scrollRef: React.RefObject<HTMLDivElement | null>;
	onWheel: (e: React.WheelEvent) => void;
	totals: readonly Total[];
	columns: TProperty[];
	colgroup: React.ReactNode;
	tableStyle: React.CSSProperties;
	/** The view to keep a picked calculation in, `null` where it can't be changed */
	views: TViews | null;
}> = (props) => {
	const { scrollRef, onWheel, totals, columns, colgroup, tableStyle, views } = props;
	if (totals.length === 0) {
		return null;
	}
	const cell = (property: TProperty | null): React.ReactNode => {
		const name = property?.name ?? TITLE;
		const total = totals.find((t) => t.property === (property?.name ?? null));
		const calculation = calculationNamed(total?.function);
		// Notion's small capitals before the value at the table's size
		const shown =
			total != null && calculation != null ? (
				<>
					<span className="text-faint text-2xs font-medium tracking-wider uppercase">
						{calculation.short}
					</span>
					<span className="text-muted tabular-nums">
						{calculatedText(total.function, total.value)}
					</span>
				</>
			) : null;
		const box = 'flex h-12.5 w-full items-center justify-end gap-1.5 px-2 whitespace-nowrap';
		if (views == null) {
			return <span className={box}>{shown}</span>;
		}
		return (
			<Menu>
				<MenuTrigger
					aria-label={shown == null ? `Calculate ${name}` : undefined}
					className={cn(
						box,
						'hover:bg-base-content/5 data-popup-open:bg-base-content/5 transition-colors duration-100',
						shown == null &&
							'text-subtle opacity-0 hover:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100'
					)}
				>
					{shown ?? (
						<>
							Calculate
							<ChevronDownIcon className="size-(--icon-xs)" />
						</>
					)}
				</MenuTrigger>
				<MenuContent align="end" className="min-w-(--w-menu-sm)">
					<MenuRadioGroup
						value={total?.function ?? 'none'}
						onValueChange={(fn: TCalculationFunction | 'none') =>
							views.updateView((v) => withCalculation(v, name, fn === 'none' ? null : fn))
						}
					>
						<MenuRadioItem value="none" closeOnClick>
							None
						</MenuRadioItem>
						{calculationsFor(property?.type ?? null).map((c) => (
							<MenuRadioItem key={c.id} value={c.id} closeOnClick>
								{c.label}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				</MenuContent>
			</Menu>
		);
	};
	return (
		<div ref={scrollRef} onWheel={onWheel} className="overflow-hidden">
			<table style={tableStyle} className="table-fixed border-separate border-spacing-0">
				{colgroup}
				<tfoot aria-label="Calculations">
					<tr className="[&>td]:border-base-content/9 [&>td]:border-t [&>td]:bg-(--table-fill) [&>td]:p-0">
						<td className={PINNED}>{cell(null)}</td>
						{columns.map((property) => (
							<td key={property.name}>{cell(property)}</td>
						))}
						<td />
					</tr>
				</tfoot>
			</table>
		</div>
	);
};

/**
 * An empty table's rows, as Notion's: "New page" across the first row, which takes a title from a click anywhere on
 * it, then two blank rows that carry the lines on, none of them a page
 */
const EmptyRows: React.FC<{ columns: TProperty[]; onCreate: (title: string) => Promise<void> }> = (
	props
) => {
	const { columns, onCreate } = props;
	return (
		<>
			<tr className={BODY_ROW}>
				<td colSpan={columns.length + 2} className="p-0">
					<NewRow onCreate={onCreate} className="h-9" />
				</td>
			</tr>
			{[0, 1].map((blank) => (
				<tr key={blank} aria-hidden className={BODY_ROW}>
					<td className={cn('h-9', CELL_LINE, PINNED)} />
					{columns.map((property) => (
						<td key={property.name} className={CELL_LINE} />
					))}
					<td />
				</tr>
			))}
		</>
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
// A header's room beside its name: its 16px icon, the gap after it and the cell's padding
const HEADER_ROOM = 40;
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

// Heights before a line is measured: a row's cells are 36px and its line, a group header adds its top padding
const ROW_HEIGHT = 37;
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
// The room before a row's title: its icon, `--icon-row`, and the `gap-1.5` after it
let titleLead = 0;

/** A row title's width in px, in the medium 14px weight the Name column shows it in, after the row's icon and gap */
function measureTitle(text: string): number {
	if (titleContext == null) {
		const root = getComputedStyle(document.documentElement);
		titleLead = tokenPx(root, '--icon-row') + 1.5 * tokenPx(root, '--spacing');
		titleContext = document.createElement('canvas').getContext('2d');
		if (titleContext != null) {
			titleContext.font = `500 14px ${getComputedStyle(document.body).fontFamily}`;
		}
	}
	return (titleContext?.measureText(text).width ?? text.length * 8) + titleLead;
}

/** A length token of the root in px, written in px or rem */
function tokenPx(root: CSSStyleDeclaration, name: string): number {
	const value = root.getPropertyValue(name).trim();
	const length = Number.parseFloat(value) || 0;
	return value.endsWith('rem') ? length * Number.parseFloat(root.fontSize) : length;
}

interface TTableViewProps {
	folder: string;
	/** The rows' query, which a drop reads the rows above the fetched ones by */
	query: RowQuery;
	/** Where dragged rows land, see `useRowOrder` */
	rowOrder: TRowOrder;
	/** Opens the menu of rows at a point, the one a right-click opens */
	onRowMenu: (paths: string[], x: number, y: number) => void;
	/** The fetched rows, those around the part in view */
	page: RowPage;
	/** Every line the table shows, see `rowItems` */
	items: TRowItem[];
	/** Adds a row named `title` in `group`, or outside groups, from a "New page" */
	onCreateIn: (group: RowGroup | null, title: string, sub?: RowGroup | null) => Promise<void>;
	/**
	 * The table's own "New page" for its rows outside groups: `first-row` across an empty table's first row, `button`
	 * under its rows, `null` for none, where each group has its own or the filters hide every row
	 */
	newPage: 'first-row' | 'button' | null;
	/** The shown properties, in order */
	columns: TProperty[];
	/** Every property, for the header menus */
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	groupProperty: TProperty | undefined;
	groupName: string;
	subGroupProperty: TProperty | undefined;
	subGroupName: string;
	onShowRows: (start: number, end: number) => void;
	onToggleGroup: (key: string) => void;
	/** `null` shows the rows without header menus, as a view block might */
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
	/** What shows under the rows and above "New page" and the calculations: why none match and "Load more" */
	foot: React.ReactNode;
}

// While the peek moves on, rows other than the peeked one drop their Open, their cells still taking clicks
const QUIET_HOVER = 'data-hover-quiet:[&_[data-row-open]]:opacity-0!';

// Cells in a range and rows selected, tinted like Notion's
const IN_RANGE = 'bg-[color:color-mix(in_oklch,var(--primary)_10%,var(--table-fill))]!';
const ROW_SELECTED = '[&>td]:bg-[color:color-mix(in_oklch,var(--primary)_10%,var(--table-fill))]!';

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
		setupOf,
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
			'h-9 scroll-mt-10 p-0',
			CELL_LINE,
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
			className={cn(BODY_ROW, isSelected && ROW_SELECTED)}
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
						{/*
						 * A click renames the row in place, as Notion's title cell does; ⌘-click and a middle click open it in a
						 * tab behind, and Open, ⌘Enter and the row's menu open it
						 */}
						<div
							onClick={(e) =>
								e.metaKey || e.ctrlKey
									? onOpen(row.path, e)
									: onStartEditing({ path: row.path, column: 0 }, null)
							}
							onMouseDown={(e) => {
								if (e.button === 1) {
									e.preventDefault();
								}
							}}
							onMouseUp={(e) => {
								if (e.button === 1) {
									onOpen(row.path, { metaKey: true, shiftKey: false });
								}
							}}
							className={cn(
								'flex cursor-text items-center pr-4 pl-2',
								wrapped.has(TITLE) ? 'min-h-9 py-2' : cn('h-9', FADE)
							)}
						>
							<span
								data-row-title=""
								className={cn(
									'text-base-content flex items-center gap-1.5 text-left font-medium',
									!wrapped.has(TITLE) && 'whitespace-nowrap'
								)}
							>
								<PageIcon path={row.path} className="shrink-0" />
								<ShownTitle path={row.path} />
							</span>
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
			{from > 0 ? <td colSpan={from} className={CELL_LINE} /> : null}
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
							isEditing={isEditing}
							initialText={isEditing ? editing.initialText : null}
							onEditingChange={(next) =>
								next ? onStartEditing({ path: row.path, column }, null) : onStopEditing()
							}
							onChange={(value) => onSetValue(row, property.name, value)}
							setup={setupOf(property)}
							className={cn(
								'pl-2',
								isWrapped && !isEditing ? 'min-h-9 py-2' : 'h-9',
								fades ? cn(FADE, 'pr-4') : 'overflow-hidden pr-2',
								!isComputedType(property.type) && 'cursor-text',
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
				<td colSpan={columns.length - 1 - to} className={CELL_LINE} />
			) : null}
			{/* Past the last column, only the row's line, as Notion's */}
			<td />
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
	/** What a click on a worked-out value's cell opens, see `TPropertyFieldProps.setup` */
	setupOf: (property: TProperty) => React.ReactNode;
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
			// The caret after the text, as Notion's editors open, so a click and a key add to the value
			onFocus={(e) => {
				const end = e.currentTarget.value.length;
				e.currentTarget.setSelectionRange(end, end);
			}}
			onBlur={commit}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter' || e.key === 'Escape') {
					commit();
				}
			}}
			className="text-base-content h-9 w-full bg-transparent font-medium outline-none"
		/>
	);
};
