import { useCompute, useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { flushSync } from 'react-dom';
import {
	Checkbox,
	DROP_LINE,
	DROP_LINE_DOWN,
	focusInPlace,
	toasts,
	useScrollEdges
} from '@/components';
import type { Row, RowGroup, RowPage, RowQuery } from '@/environment';
import { useWhileShown } from '@/hooks';
import { cn } from '@/lib';
import { writeClipboard } from '../../../editor';
import {
	openMode,
	useIsReadOnly,
	useWorkspace,
	type TOpenPagesIn,
	type TOpenPress,
	type TTypedTitle,
	type WorkspaceCx
} from '../../../workspace';
import { isManyValued, type TDatabaseSchema, type TProperty } from '../../database';
import { RollupSetup, type TDatabaseControls } from '../../properties/PropertyMenu';
import { NewRow } from '../../rows/FootRow';
import { GroupHeader } from '../../rows/GroupHeader';
import { rowsNamed } from '../../rows/related-rows';
import { groupSpanAt, rowAt, rowsAt, type TRowItem } from '../../rows/row-window';
import { groupLabel, type TNewRowCells } from '../../rows/rows';
import type { TRowOrder } from '../../rows/use-row-order';
import { useShownRows, useVirtualRows } from '../../rows/use-virtual-rows';
import { useHeld } from '../../use-held';
import { ROW_TEXT } from '../parts/row-text';
import { CarriedRows, RowGutter, useRowDrag } from './row-drag';
import { SelectionBar } from './SelectionBar';
import { BODY_ROW, frozenStyle, TABLE_FOOT_ROW, TABLE_ROWS, TO_LAST_ROW } from './table-classes';
import { TableFoot } from './TableFoot';
import { TableGridCx, type TCell, type TCellWrite, type TPaste } from './TableGridCx';
import { TableHead } from './TableHead';
import { EmptyRows, Spacer, TableRow } from './TableRow';
import { useColumnWidths } from './use-column-widths';
import { useLinkedScroll } from './use-linked-scroll';

/*
 * The table's fill: what it sits on, the page's panel or the background of a callout or colored block around it, as
 * Notion draws a table without a fill of its own, so one inside a callout doesn't stand out. Its cells paint it rather
 * than nothing, opaque so the frozen columns and the sticky header cover what scrolls under them.
 */
const TABLE_FILL = '[--table-fill:var(--content-background,var(--base-200))]';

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
		onLand,
		items,
		properties,
		schemas,
		groupProperty,
		groupName,
		subGroupProperty,
		subGroupName,
		controls,
		wrapped,
		hasVerticalLines,
		hasPageIcons,
		widths,
		frozen: frozenCount,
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
		onTrash,
		trashed,
		newRow,
		isNewRowPlaced,
		onAddRow,
		onAddRows,
		onFocusRow,
		newPage,
		foot
	} = props;
	const workspace = useWorkspace();
	// The columns, in the order a header was dropped in until the view shows it, see `useHeld`
	const [columns, holdColumns] = useHeld(props.columns);
	// The hidden field a paste goes to, since WebKit pastes only where text can be typed
	const pasteRef = React.useRef<HTMLTextAreaElement>(null);
	// The grid: the header and the rows, which take the keys
	const boxRef = React.useRef<HTMLDivElement>(null);
	// The rows' sideways scrolling, the header's and that of the calculations under "New page", which move as one
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const headRef = React.useRef<HTMLDivElement>(null);
	const calcRef = React.useRef<HTMLDivElement>(null);
	const linkScroll = useLinkedScroll([scrollRef, headRef, calcRef]);
	// Calculations that show up take the rows' place
	const hasFoot = page.totals.length > 0;
	React.useLayoutEffect(() => {
		if (calcRef.current != null && scrollRef.current != null) {
			calcRef.current.scrollLeft = scrollRef.current.scrollLeft;
		}
	}, [hasFoot]);
	const [grid] = React.useState(() => new TableGridCx());
	const isReadOnly = useIsReadOnly();
	const focusGrid = React.useCallback((): void => {
		if (boxRef.current != null) {
			focusInPlace(boxRef.current);
		}
	}, []);
	// Once what closes now, a cell's editor or a menu, has given its focus up, unless focus went to something else
	const focusGridNext = React.useCallback((): void => {
		requestAnimationFrame(() => {
			if (document.activeElement == null || document.activeElement === document.body) {
				focusGrid();
			}
		});
	}, [focusGrid]);
	React.useEffect(
		() =>
			grid.mount({
				focus: focusGrid,
				focusPaste: () => pasteRef.current != null && focusInPlace(pasteRef.current),
				copy: (text, html) => {
					void writeClipboard(text, html).catch((error: unknown) => console.error(error));
				},
				tellLeftOut: (count) =>
					tellLeftOut(count, 'Past the last column, or not a value of its column')
			}),
		[grid, focusGrid]
	);
	// Listened to itself, since React leaves out the focus a popup gives back as it unmounts
	React.useEffect(() => {
		const box = boxRef.current;
		const onFocus = (): void => grid.focus();
		box?.addEventListener('focus', onFocus);
		return () => box?.removeEventListener('focus', onFocus);
	}, [grid]);
	// Writes several cells as one step for ⌘Z
	const setValues = async (writes: TCellWrite[]): Promise<void> => {
		const found = await withRowsNamed(workspace, properties, writes);
		await workspace.history.joined(async () => {
			for (const [row, name, value] of found) {
				onSetValue(row, name, value);
			}
		});
	};
	const paste = async ({ renames, writes, rows }: TPaste): Promise<void> => {
		const found = await withRowsNamed(workspace, properties, writes);
		const cells = await Promise.all(
			rows.map(async ({ title, values }): Promise<TNewRowCells> => {
				const writes = Object.entries(values).map(([name, value]): [null, string, unknown] => [
					null,
					name,
					value
				]);
				const named = await withRowsNamed(workspace, properties, writes);
				return { title, values: Object.fromEntries(named.map(([, name, value]) => [name, value])) };
			})
		);
		await workspace.history.joined(async () => {
			for (const [row, title] of renames) {
				void rename(row, { text: title });
			}
			for (const [row, name, value] of found) {
				onSetValue(row, name, value);
			}
			if (cells.length > 0) {
				const last = items[grid.rowLines.at(-1) ?? -1];
				const span = last?.kind === 'row' ? groupSpanAt(page.groups, last.index) : null;
				await onAddRows(cells, span?.group, span?.sub);
			}
		});
	};
	// The grid reads what this render shows, so its keys and clicks act on the rows and columns on screen
	grid.sync({
		page,
		items,
		columns,
		latestPath: (path) => workspace.paths.latestPath(path),
		selected,
		onSetValue,
		onSetValues: (writes) => void setValues(writes),
		onPaste: (pasted) => void paste(pasted),
		onAddRow,
		onSelectRows,
		onTrash,
		onOpen: (path) => onOpenRow(path),
		canSetUp: controls != null,
		isReadOnly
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
	// A new row's name takes the caret as the row shows, so the keys typed next go into it
	React.useLayoutEffect(() => {
		if (newRow != null) {
			grid.startNaming(newRow);
		}
	}, [grid, newRow]);
	// Rows moved to Trash leave the keys in the table, which the menu or the bar that moved them took
	const seenTrashedRef = React.useRef(trashed);
	React.useLayoutEffect(() => {
		if (trashed !== seenTrashedRef.current) {
			seenTrashedRef.current = trashed;
			grid.goOnPast(trashed);
			focusGridNext();
		}
	}, [grid, trashed, focusGridNext]);
	const focusedCell = editing ?? cursor;
	const focusedRow = focusedCell?.path ?? null;
	const focusedColumn = focusedCell?.column;
	React.useEffect(
		() => onFocusRow(focusedRow, focusedColumn),
		[onFocusRow, focusedRow, focusedColumn]
	);

	const virtual = useVirtualRows(boxRef, items.length, (i) =>
		items[i]?.kind === 'group' ? GROUP_HEIGHT : ROW_HEIGHT
	);
	useShownRows(virtual.items, items, onShowRows);
	const { rowLines } = grid;
	// A row in several groups shows on a line in each
	const isRepeated = isManyValued(groupProperty?.type) || isManyValued(subGroupProperty?.type);
	const lineKey = (row: Row, line: number): string => {
		const key = workspace.paths.pageKey(row.path);
		return isRepeated ? `${key}/${grid.groupOfLine(line) ?? ''}` : key;
	};

	const isViewBlock = controls == null;
	const columnSizes = useColumnWidths({
		folder,
		page,
		columns,
		widths,
		frozen: frozenCount,
		onResizeColumn,
		scrollRef
	});
	const shownColumns = columnSizes.shown;
	const { frozen } = shownColumns;
	const cursorLine = cursor == null ? -1 : grid.lineOf(cursor.path, cursor.group);
	const editingLine = editing == null ? -1 : grid.lineOf(editing.path, editing.group);
	const columnCount = columns.length + 1;

	const { virtualizer } = virtual;
	const shownCursorRef = React.useRef<TCell | null>(null);
	React.useEffect(() => {
		// The cell the keys come back to stays where it is, see `TableGridCx.focus`
		if (cursor == null || cursor === shownCursorRef.current) {
			return;
		}
		shownCursorRef.current = cursor;
		const cell = boxRef.current?.querySelector(
			`tr[data-index="${cursorLine}"] > [data-cell$=":${cursor.column}"]`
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
				?.closest<HTMLElement>('[data-cell]');
			const line = found?.closest<HTMLElement>('tr')?.dataset['index'];
			if (found != null && line != null) {
				const column = Number(found.dataset['cell']?.split(':').at(-1));
				grid.fillTo({ line: Number(line), column });
			}
		};
		const onUp = (): void => {
			window.removeEventListener('pointermove', onMove);
			grid.endFill();
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp, { once: true });
	});

	// The gutter's rows, left of the table: a hovered row's ⋮⋮ and its checkbox, see `RowGutter`
	const [hoveredLine, setHoveredLine] = React.useState<number | null>(null);
	const firstLine = virtual.items[0];
	const gutterRows = virtual.items.flatMap((line) => {
		const row = grid.rowOfLine(line.index);
		return row == null || firstLine == null
			? []
			: [
					{
						row,
						line: line.index,
						top: virtual.before + line.start - firstLine.start,
						height: line.size
					}
				];
	});
	const rowsRef = React.useRef<HTMLDivElement>(null);
	// Where a dragged column would land, in the table's box, see `TableHead`
	const [columnLine, setColumnLine] = React.useState<number | null>(null);
	const placeColumnLine = React.useCallback((x: number | null): void => {
		const left = boxRef.current?.getBoundingClientRect().left ?? 0;
		setColumnLine(x == null ? null : x - left);
	}, []);
	const rowDrag = useRowDrag({
		query,
		page,
		items,
		selected,
		rowOrder,
		groupProperty,
		groupName,
		subGroupProperty,
		subGroupName,
		rowsRef,
		scrollRef,
		lineOf: (path, group) => grid.lineOf(path, group),
		onSetValue,
		onSelectRows,
		onCarry: (paths) => grid.carry(paths),
		onRowMenu,
		onLand
	});
	const { drag } = rowDrag;
	const keepPlace = useEventCallback(rowDrag.keepPlace);
	// A row added below another stays there once it is named, its name and its place undone as one
	const rename = useEventCallback(async (row: Row, title: TTypedTitle): Promise<void> => {
		const { history, paths } = workspace;
		const isPlaced =
			isNewRowPlaced && newRow != null && paths.latestPath(newRow) === paths.latestPath(row.path);
		if (newRow != null && paths.latestPath(newRow) === paths.latestPath(row.path)) {
			grid.noteNamed(newRow);
		}
		if (isPlaced) {
			history.joinNext();
		}
		await onRename(row, title);
		if (isPlaced) {
			keepPlace(paths.latestPath(newRow));
		}
	});

	const selectCell = useEventCallback((cell: TCell, isExtending: boolean): void =>
		grid.select(cell, isExtending)
	);
	const startEditing = useEventCallback((cell: TCell, initialText: string | null): void =>
		grid.startEditing(cell, initialText)
	);
	const stopEditing = useEventCallback((): void => {
		const ending = grid.takeEnding();
		// A press outside the table leaves it, the cell's row with it
		if (ending === 'outside') {
			grid.stopEditing();
			grid.blur();
			return;
		}
		// Ended with Enter, Escape or Tab: back to the table at once, so the next key already moves. Waiting a
		// frame lost the keys of anyone typing ahead.
		if (ending != null) {
			// The editor must be gone before the table takes focus, or its blur would commit a second time
			// eslint-disable-next-line @eslint-react/dom-no-flush-sync
			flushSync(() => grid.stopEditing());
			focusGrid();
			if (ending.key === 'Tab') {
				grid.moveOn(ending.shiftKey);
			} else if (ending.key === 'Enter' && ending.shiftKey) {
				// Once the name that just ended is on its way, which the row added waits for, see `HeldRowCx.add`
				queueMicrotask(() => grid.addBelow());
			}
			return;
		}
		grid.stopEditing();
		// Ended by a click: back to the table
		focusGridNext();
	});

	// A press anywhere is outside the table, until React passes it up to the table, a press in a cell's popup too
	useWhileShown(() => {
		const onPress = (): void => grid.notePress(false);
		window.addEventListener('pointerdown', onPress, true);
		return () => window.removeEventListener('pointerdown', onPress, true);
	}, [grid]);

	const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		// Keys in an editor, also one in a popover, which React passes up the tree
		if (event.target === event.currentTarget && grid.key(event)) {
			event.preventDefault();
		}
	};

	const colgroup = (
		<colgroup>
			<col style={{ width: columnSizes.title }} />
			{columns.map((property, i) => (
				<col key={property.name} style={{ width: columnSizes.others[i] }} />
			))}
			<col />
		</colgroup>
	);
	// The last column takes what is left, at least the room its button needs
	const tableStyle = { width: `max(100%, ${columnSizes.total}px)` };
	const frozenAt = frozenStyle(columnSizes.all, frozen);

	// A wheel's sideways part over the header or the calculations scrolls the rows, as their boxes don't scroll by it
	const forwardWheel = (e: React.WheelEvent): void => {
		if (scrollRef.current != null && e.deltaX !== 0) {
			scrollRef.current.scrollLeft += e.deltaX;
		}
	};

	return (
		// The table, header, rows and foot, with where its frozen columns stay
		<div style={frozenAt}>
			<div className="relative [anchor-scope:--table-rows]">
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
						focusGrid();
					}}
					// Editors, also those in popovers, pass their keys up the React tree first
					onKeyDownCapture={(e) => grid.noteKey(e)}
					onPointerDownCapture={(e) => {
						grid.notePress(true);
						if (e.currentTarget.contains(e.target as Node)) {
							grid.forgetPlace();
						}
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
					data-scrolled={edges['data-overflow-start']}
					data-hover-quiet={isHoverQuiet ? '' : undefined}
					data-no-lines={hasVerticalLines ? undefined : ''}
					// A column, so the header's margin below stays its own, see the header
					className={cn(
						'group/grid relative flex flex-col outline-none',
						TABLE_FILL,
						ROW_TEXT,
						TABLE_FOOT_ROW,
						QUIET_HOVER,
						// A range or selected rows are the table's, never the browser's text selection
						(isRange || selected.size > 0) && 'select-none'
					)}
				>
					{/*
					 * The header sticks to the top of the page while its rows scroll past, like Notion's. It is a table of its
					 * own, since the rows' sideways scrolling would hold a sticky header inside it, and scrolls sideways with them.
					 * A margin below it as tall as a row and the sideways scroll bar, which the rows take back, ends its sticking
					 * one row before the table does: it leaves with the last row instead of staying over it, above what follows.
					 * Its fill stays opaque, so rows scrolling under it never show through.
					 */}
					{columnLine != null ? (
						// Where a dragged column lands, from the header down through the last row, as Notion's
						<div
							aria-hidden
							data-drop-line=""
							style={{ left: columnLine }}
							className={cn(DROP_LINE_DOWN, TO_LAST_ROW, 'absolute z-[3] -translate-x-1/2')}
						/>
					) : null}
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
						onPointerEnter={() => setHoveredLine(null)}
					>
						{hasRowBoxes ? (
							<div
								className={cn(
									'absolute bottom-0 -left-8 flex h-(--content-table-row) w-8 items-center justify-center',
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
						{selected.size > 0 && !isReadOnly ? (
							<SelectionBar
								folder={folder}
								rows={rowsAt(page, selected)}
								count={selected.size}
								properties={properties}
								onSet={(rows, name, value) => void setValues(rows.map((row) => [row, name, value]))}
								onTrash={() => grid.trashSelected()}
								onClear={() => onSelectRows(new Set())}
							/>
						) : null}
						<div
							ref={headRef}
							onWheel={forwardWheel}
							onScroll={linkScroll}
							className="overflow-hidden"
						>
							<table style={tableStyle} className="table-fixed border-separate border-spacing-0">
								{colgroup}
								<TableHead
									folder={folder}
									columns={columns}
									properties={properties}
									schemas={schemas}
									controls={controls}
									frozen={frozen}
									widths={columnSizes.all}
									minWidths={columnSizes.minWidths}
									onResize={columnSizes.resize}
									onMove={holdColumns}
									onDropLine={placeColumnLine}
								/>
							</table>
						</div>
					</div>
					<div
						ref={rowsRef}
						className="relative -mt-11.25"
						onPointerOver={(e) => {
							const tr = (e.target as Element).closest<HTMLElement>('tr[data-row-path]');
							if (tr != null) {
								setHoveredLine(Number(tr.dataset['index']));
							}
						}}
						onPointerLeave={() => setHoveredLine(null)}
					>
						<RowGutter
							rows={gutterRows}
							canTick={hasRowBoxes}
							hoveredLine={hoveredLine}
							onHover={setHoveredLine}
							selected={selected}
							onTick={(path, isShift) => grid.tick(path, isShift)}
							rowDrag={rowDrag}
							groupOf={(line) => grid.groupOfLine(line)}
							onAddBelow={(row, line) => {
								const item = items[line];
								const span = item?.kind === 'row' ? groupSpanAt(page.groups, item.index) : null;
								onAddRow(span?.group, span?.sub, row.path);
							}}
						/>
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
								linkScroll(e);
								shownColumns.update();
							}}
							// Columns past the right edge are cut there without a fade, as a board's are, Notion's and a native
							// scroll view's; the frozen columns cover the start. In a page the scroll bar shows on hover, like
							// Notion's.
							className={cn(
								'isolate overflow-x-auto overflow-y-hidden',
								isViewBlock && 'scrollbar-x'
							)}
						>
							<table
								style={tableStyle}
								className={cn('table-fixed border-separate border-spacing-0', TABLE_ROWS)}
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
																isSub ? 'hover:bg-fill-hover' : 'bg-fill-subtle hover:bg-fill-hover'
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
														<NewRow
															label={`New page in ${label}`}
															onAdd={() => onAddRow(item.group, item.sub)}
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
													<td colSpan={columnCount + 1} className="h-(--content-table-row)" />
												</tr>
											);
										}
										return (
											<TableRow
												key={lineKey(row, line.index)}
												line={line.index}
												group={grid.groupOfLine(line.index)}
												measureRef={virtualizer.measureElement}
												folder={folder}
												row={row}
												columns={columns}
												firstColumn={shownColumns.first}
												lastColumn={shownColumns.last}
												frozen={frozen}
												wrapped={wrapped}
												hasPageIcon={hasPageIcons}
												cursorColumn={
													cursor != null && cursorLine === line.index ? cursor.column : null
												}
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
												editing={editingLine === line.index ? editing : null}
												onSelect={selectCell}
												onStartEditing={startEditing}
												onStopEditing={stopEditing}
												onSetValue={onSetValue}
												onRename={(renamed, title) => void rename(renamed, title)}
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
										<EmptyRows columns={columns} frozen={frozen} onAdd={() => onAddRow()} />
									) : null}
								</tbody>
							</table>
						</div>
						{/* Over the rows, their frozen cells too, and under the header */}
						{rowDrag.dropLine != null ? (
							<div
								aria-hidden
								data-drop-line=""
								style={{ top: rowDrag.dropLine }}
								className={cn(DROP_LINE, 'absolute inset-x-0 z-[1] -translate-y-1/2')}
							/>
						) : null}
					</div>
				</div>
				{frozen > 0 && edges['data-overflow-start'] != null ? (
					// While the rows scroll under the frozen columns, one hairline and shadow runs down their edge, from the
					// header to the last row, as Notion's, rather than one per cell; what is under the rows has none
					<div
						aria-hidden
						className={cn(
							TO_LAST_ROW,
							'shadow-pinned pointer-events-none absolute left-0 z-[2] w-(--frozen-width)'
						)}
					/>
				) : null}
			</div>
			{rowOrder.dialog}
			{/* Under the rows, as Notion's: why none match, Load more, "New page", then the calculations */}
			<div className={cn(TABLE_FILL, ROW_TEXT, TABLE_FOOT_ROW)}>
				{foot}
				{newPage === 'foot' ? <NewRow onAdd={() => onAddRow()} /> : null}
				<TableFoot
					scrollRef={calcRef}
					onWheel={forwardWheel}
					onScroll={linkScroll}
					totals={page.totals}
					columns={columns}
					frozen={frozen}
					colgroup={colgroup}
					tableStyle={tableStyle}
					views={controls?.views ?? null}
				/>
			</div>
		</div>
	);
};

interface TTableViewProps {
	folder: string;
	/** The rows' query, which a drop reads the rows above the fetched ones by */
	query: RowQuery;
	/** Where dragged rows land, see `useRowOrder` */
	rowOrder: TRowOrder;
	/** Moves rows to Trash, and the rows moved last, see `TLayoutProps.trashed` */
	onTrash: (paths: string[]) => void;
	trashed: readonly string[];
	/** Opens the menu of rows at a point, the one a right-click opens */
	onRowMenu: (paths: string[], x: number, y: number, owner: Element) => void;
	/** The fetched rows, those around the part in view */
	page: RowPage;
	/** Shows rows as a drop put them until Rust's arrive, see `TLayoutProps.onLand` */
	onLand: (page: RowPage) => void;
	/** Every line the table shows, see `rowItems` */
	items: TRowItem[];
	/** Adds a row in `group`, or outside groups, from a "New page", see `TLayoutProps.onAddRow` */
	onAddRow: (group?: RowGroup, sub?: RowGroup | null, below?: string | null) => void;
	/** Adds rows with their cells filled, see `TLayoutProps.onAddRows` */
	onAddRows: (rows: TNewRowCells[], group?: RowGroup, sub?: RowGroup | null) => Promise<void>;
	/** The row just added, whose name takes the caret, see `TLayoutProps.newRow` */
	newRow: string | null;
	/** Whether it was added below another row, see `TLayoutProps.isNewRowPlaced` */
	isNewRowPlaced: boolean;
	/** Tells which row the keys are on, see `TLayoutProps.onFocusRow` */
	onFocusRow: (path: string | null, column?: number) => void;
	/**
	 * The table's own "New page" for its rows outside groups: `first-row` in an empty table's first row, `foot`
	 * under its rows, `null` for none, where each group has its own or the filters hide every row
	 */
	newPage: 'first-row' | 'foot' | null;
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
	/** Columns whose cells wrap onto more lines, the view's `wrap`, `title` for the title */
	wrapped: ReadonlySet<string>;
	/** Lines between the columns, Notion's Show vertical lines, the view's `show_vertical_lines` */
	hasVerticalLines: boolean;
	/** The page icon before each row's title, Notion's Show page icon, the view's `show_page_icon` */
	hasPageIcons: boolean;
	/** Columns dragged to a width of their own, the view's `widths`, `title` for the title */
	widths: Readonly<Partial<Record<string, number>>> | null | undefined;
	/** How many columns the view keeps in place as it scrolls sideways, Name the first, the view's `frozen_columns` */
	frozen: number;
	/** Keeps a column's width after its edge is dragged; `null` where the widths can't be kept */
	onResizeColumn: ((name: string, width: number) => void) | null;
	/** Where the view opens its rows, Notion's "Open pages in", whose icon a hovered row's Open shows */
	openIn: TOpenPagesIn | null | undefined;
	/** Opens a row as its view says, see `useOpenRow` */
	onOpenRow: (path: string, press?: TOpenPress) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	onRename: (row: Row, title: TTypedTitle) => Promise<void>;
	/** Rows selected from a range, which the selection bar acts on */
	selected: ReadonlySet<string>;
	onSelectRows: (paths: ReadonlySet<string>) => void;
	/** Whether rows show their checkboxes in the gutter left of the table, as on a database's own page */
	hasRowBoxes: boolean;
	/** What shows under the rows and above "New page" and the calculations: why none match and "Load more" */
	foot: React.ReactNode;
}

// Heights before a line is measured: a row's cells are 36px and its line, a group header adds its top padding
const ROW_HEIGHT = 37;
const GROUP_HEIGHT = 44;

// While the peek moves on, rows other than the peeked one drop their Open, their cells still taking clicks
const QUIET_HOVER =
	'data-hover-quiet:[&_[data-row-open]]:absolute! data-hover-quiet:[&_[data-row-open]]:opacity-0!';

function isInArea(at: number, area: { top: number; bottom: number }): boolean {
	return at >= area.top && at <= area.bottom;
}

/**
 * `writes` with a text for a relation, such as a pasted one, as the rows it names, `rowsNamed`. One naming a row that
 * isn't there is left out and told.
 */
async function withRowsNamed<TTarget>(
	workspace: WorkspaceCx,
	properties: readonly TProperty[],
	writes: readonly [TTarget, string, unknown][]
): Promise<[TTarget, string, unknown][]> {
	const texts = writes.flatMap(([, name, value], at) => {
		const property = properties.find((p) => p.name === name);
		return property?.type === 'relation' && typeof value === 'string'
			? [{ at, property, text: value }]
			: [];
	});
	if (texts.length === 0) {
		return [...writes];
	}
	const rows = new Map<number, unknown>();
	for (const [i, linked] of (await rowsNamed(workspace, texts)).entries()) {
		rows.set(texts[i]?.at ?? -1, linked);
	}
	const left = texts.filter(({ at }) => rows.get(at) == null);
	if (left.length > 0) {
		const [first] = left;
		const { text, property } = first ?? {};
		tellLeftOut(
			left.length,
			`${property?.name ?? 'The relation'} has no page “${text ?? ''}”${left.length > 1 ? ', among others' : ''}`
		);
	}
	return writes.flatMap(([target, name, value], at): [TTarget, string, unknown][] => {
		if (!rows.has(at)) {
			return [[target, name, value]];
		}
		const linked = rows.get(at);
		return linked == null ? [] : [[target, name, linked]];
	});
}

function tellLeftOut(count: number, description: string): void {
	toasts.add({
		title: count === 1 ? "1 value wasn't pasted" : `${count} values weren't pasted`,
		description,
		type: 'warning'
	});
}
