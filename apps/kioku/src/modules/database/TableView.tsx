import { useCompute, useEventCallback } from 'feature-react/state';
import { ArrowUpRight, Bot } from 'lucide-react';
import React from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components';
import type { TRow } from '@/environment';
import { cn, useScrollEdges } from '@/lib';
import { useWorkspace } from '../workspace';
import { columnWidth, END_CELL, fittingColumns, nameWidth } from './column-widths';
import { COMPUTED_TYPES, type TDatabaseSchema, type TProperty } from './database';
import { GroupHeader, groupKey } from './GroupHeader';
import { isEditable, isTextType, PropertyField } from './PropertyField';
import { AddPropertyButton, ColumnHeader, type TDatabaseControls } from './PropertyMenu';
import type { TRowSection } from './use-database';

// Notion-style cell editing keeps hairline column edges to aim at, with row hairlines like the page's Markdown
// tables
const COLUMN_DIVIDER = 'border-border-1 border-l-[0.5px]';
// The header fill of the page's Markdown tables, opaque so the pinned Name column covers what scrolls under it
const HEADER_ROW =
	'text-muted-foreground-1 text-left text-xs [&>th]:bg-(--inset) [&>th:first-child]:rounded-l-(--radius-card) [&>th:last-child]:rounded-r-(--radius-card)';
// A hover fill laid over the panel, opaque for the same reason
const BODY_ROW =
	'group [&>td]:bg-panel [&>td]:border-border-1 [&>td]:border-b-[0.5px] [&>td]:transition-colors [&>td]:duration-100 hover:[&>td]:bg-[color-mix(in_oklch,var(--fg)_4%,var(--panel))]';
// Name stays in place while the other columns scroll sideways, with a hairline and a soft shadow at its edge
// once something is under it
const PINNED =
	'sticky left-0 z-[1] group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_var(--border-3),8px_0_8px_-8px_oklch(0%_0_0/0.16)] dark:group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_var(--border-3),8px_0_8px_-8px_oklch(0%_0_0/0.5)]';
// Long values run into the cell's right padding and fade out there, like Capy's titles, instead of clipping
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
 */
export const TableView: React.FC<TTableViewProps> = (props) => {
	const {
		folder,
		sections,
		columns: allColumns,
		properties,
		schemas,
		groupProperty,
		groupName,
		collapsed,
		onToggleGroup,
		controls,
		onSetValue,
		onRename
	} = props;
	const workspace = useWorkspace();
	const boxRef = React.useRef<HTMLDivElement>(null);
	const gridRef = React.useRef<HTMLDivElement>(null);
	const endedByKeyRef = React.useRef(false);
	const [cursor, setCursor] = React.useState<TCell | null>(null);
	const [editing, setEditing] = React.useState<TEditing | null>(null);
	// Rows changed outside Kioku lock until the change is reviewed, like pages do
	const lockedKey = useCompute(
		workspace.versions.$outside,
		(list) => list.map((change) => change.path).join('\n'),
		[]
	);
	const locked = React.useMemo(() => new Set(lockedKey.split('\n')), [lockedKey]);

	const visible = sections.flatMap((s) =>
		s.group != null && collapsed.has(groupKey(s.group.value)) ? [] : s.rows
	);

	// Columns take their type's width and Name fits its titles. An embedded view shows the columns that fit
	// its page's column and a chip opening the database for the rest, rather than scrolling inside the page.
	const isEmbedded = controls == null;
	const available = useWidth(boxRef, isEmbedded);
	const titleWidth = nameWidth(
		visible.map((row) => row.title),
		measureTitle
	);
	// At least as wide as the header's icon and 13px name, so a name such as Start never cuts off
	const allWidths = allColumns.map((property) =>
		Math.max(
			columnWidth(property.type),
			Math.min(220, Math.ceil((measureTitle(property.name) * 13) / 14) + 36)
		)
	);
	const shownCount =
		isEmbedded && available != null
			? fittingColumns(titleWidth, allWidths, available)
			: allColumns.length;
	const columns = allColumns.slice(0, shownCount);
	const hiddenCount = allColumns.length - shownCount;
	const tableWidth =
		allWidths.slice(0, shownCount).reduce((sum, w) => sum + w, titleWidth) + END_CELL;
	const rowIndex = cursor == null ? -1 : visible.findIndex((r) => r.path === cursor.path);
	const columnCount = columns.length + 1;

	React.useEffect(() => {
		if (cursor != null) {
			gridRef.current
				?.querySelector(`[data-cell="${CSS.escape(`${cursor.path}:${cursor.column}`)}"]`)
				?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		}
	}, [cursor]);

	const edges = useScrollEdges(gridRef, 'x');
	const propertyAt = (column: number): TProperty | null => columns[column - 1] ?? null;
	const open = useEventCallback((path: string) => workspace.open(path));

	const startEditing = useEventCallback((cell: TCell, initialText: string | null): void => {
		const property = propertyAt(cell.column);
		const row = visible.find((r) => r.path === cell.path);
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
			gridRef.current?.focus({ preventScroll: true });
			return;
		}
		setEditing(null);
		// Ended by a click: back to the table unless the click went to something else
		requestAnimationFrame(() => {
			if (document.activeElement == null || document.activeElement === document.body) {
				gridRef.current?.focus({ preventScroll: true });
			}
		});
	});

	const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		// Keys in an editor, also one in a popover, which React passes up the tree
		if (event.target !== event.currentTarget || editing != null || !visible.length) {
			return;
		}
		const move = (rowDelta: number, columnDelta: number): void => {
			event.preventDefault();
			if (cursor == null || rowIndex < 0) {
				setCursor({ path: visible[0]?.path ?? '', column: 0 });
				return;
			}
			let column = cursor.column + columnDelta;
			let next = rowIndex + rowDelta;
			// Tab wraps to the next or previous row
			if (event.key === 'Tab' && column >= columnCount) {
				column = 0;
				next++;
			} else if (event.key === 'Tab' && column < 0) {
				column = columnCount - 1;
				next--;
			}
			const row = visible[Math.max(0, Math.min(visible.length - 1, next))];
			setCursor({
				path: row?.path ?? cursor.path,
				column: Math.max(0, Math.min(columnCount - 1, column))
			});
		};
		const property = cursor == null ? null : propertyAt(cursor.column);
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
				setCursor(null);
				return;
			case 'Enter':
				if (cursor != null && rowIndex >= 0) {
					event.preventDefault();
					startEditing(cursor, null);
				}
				return;
			case ' ':
				if (cursor != null && property?.type === 'checkbox') {
					event.preventDefault();
					startEditing(cursor, null);
				}
				return;
		}
		const isTyping = event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
		if (isTyping && cursor != null && rowIndex >= 0) {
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

	return (
		<div ref={boxRef}>
			<div
				ref={gridRef}
				role="grid"
				tabIndex={0}
				aria-label="Pages"
				onKeyDown={onKeyDown}
				// Editors, also those in popovers, pass their keys up the React tree first
				onKeyDownCapture={(e) => {
					endedByKeyRef.current = ['Enter', 'Escape', 'Tab'].includes(e.key);
				}}
				onBlur={(e) => {
					if (editing == null && !e.currentTarget.contains(e.relatedTarget)) {
						setCursor(null);
					}
				}}
				// The right edge fades while more columns are out of view, like Capy's lists; the pinned Name column
				// covers the start
				data-overflow-end={edges['data-overflow-end']}
				data-scrolled={edges['data-overflow-start']}
				className="group/grid scroll-fade-x overflow-x-auto outline-none"
			>
				<table
					// The last column takes what is left, at least the room its button needs
					style={{ width: `max(100%, ${tableWidth}px)` }}
					className="table-fixed border-separate border-spacing-0 text-sm"
				>
					<colgroup>
						<col style={{ width: titleWidth }} />
						{columns.map((property, i) => (
							<col key={property.name} style={{ width: allWidths[i] }} />
						))}
						<col />
					</colgroup>
					<thead>
						<tr className={HEADER_ROW}>
							<ColumnHeader
								folder={folder}
								property={null}
								properties={properties}
								schemas={schemas}
								controls={controls}
								className={PINNED}
							/>
							{columns.map((property) => (
								<ColumnHeader
									key={property.name}
									folder={folder}
									property={property}
									properties={properties}
									schemas={schemas}
									controls={controls}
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
								) : hiddenCount > 0 ? (
									<button
										type="button"
										onClick={() => workspace.open(folder)}
										className="text-muted-foreground-2 hover:text-foreground hover:bg-secondary ml-1 flex h-6 items-center rounded px-1.5 text-xs whitespace-nowrap transition-colors duration-100"
									>
										+{hiddenCount} more
									</button>
								) : null}
							</th>
						</tr>
					</thead>
					<tbody>
						{sections.map((section) => {
							const key = section.group == null ? 'all' : groupKey(section.group.value);
							const isCollapsed = section.group != null && collapsed.has(key);
							return (
								<React.Fragment key={key}>
									{section.group != null ? (
										<tr>
											<th
												colSpan={columnCount + 1}
												scope="colgroup"
												className="p-0 pt-2 text-left font-normal"
											>
												<GroupHeader
													group={section.group}
													property={groupProperty}
													name={groupName}
													isCollapsed={isCollapsed}
													onToggle={() => onToggleGroup(key)}
													className="bg-section hover:bg-secondary mb-0.5 w-full rounded-(--radius-card)"
												/>
											</th>
										</tr>
									) : null}
									{isCollapsed
										? null
										: section.rows.map((row) => (
												<TableRow
													key={row.path}
													folder={folder}
													row={row}
													columns={columns}
													schemas={schemas}
													isLocked={locked.has(row.path)}
													cursorColumn={cursor?.path === row.path ? cursor.column : null}
													editing={editing?.path === row.path ? editing : null}
													onSelect={setCursor}
													onStartEditing={startEditing}
													onStopEditing={stopEditing}
													onSetValue={onSetValue}
													onRename={onRename}
													onOpen={open}
												/>
											))}
								</React.Fragment>
							);
						})}
					</tbody>
				</table>
			</div>
		</div>
	);
};

/** The width of `ref`'s box while `isOn`, following resizes; `null` until measured */
function useWidth(ref: React.RefObject<HTMLElement | null>, isOn: boolean): number | null {
	const [width, setWidth] = React.useState<number | null>(null);
	React.useLayoutEffect(() => {
		const box = ref.current;
		if (!isOn || box == null) {
			return;
		}
		setWidth(box.clientWidth);
		const observer = new ResizeObserver(() => setWidth(box.clientWidth));
		observer.observe(box);
		return () => observer.disconnect();
	}, [ref, isOn]);
	return width;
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
	sections: TRowSection[];
	/** The shown properties, in order */
	columns: TProperty[];
	/** Every property, for the header menus */
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	groupProperty: TProperty | undefined;
	groupName: string;
	collapsed: ReadonlySet<string>;
	onToggleGroup: (key: string) => void;
	/** `null` shows the rows without header menus, as an embedded view might */
	controls: TDatabaseControls | null;
	onSetValue: (row: TRow, name: string, value: unknown) => void;
	onRename: (row: TRow, title: string) => void;
}

const SELECTED = 'shadow-[inset_0_0_0_1.5px_color-mix(in_oklch,var(--primary)_60%,transparent)]';

/** One row; only rows whose cursor or editor changes render again, so moving stays quick in big tables */
const TableRow: React.FC<TTableRowProps> = React.memo((props) => {
	const {
		folder,
		row,
		columns,
		schemas,
		isLocked,
		cursorColumn,
		editing,
		onSelect,
		onStartEditing,
		onStopEditing,
		onSetValue,
		onRename,
		onOpen
	} = props;
	const cell = (column: number): string =>
		cn(
			'h-8 p-0',
			column > 0 && COLUMN_DIVIDER,
			(editing?.column === column || cursorColumn === column) && SELECTED
		);

	return (
		<tr className={BODY_ROW}>
			<td
				data-cell={`${row.path}:0`}
				className={cn(cell(0), PINNED)}
				onPointerDown={() => onSelect({ path: row.path, column: 0 })}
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
						<div className={cn('flex h-8 items-center pr-4 pl-2', FADE)}>
							<button
								type="button"
								tabIndex={-1}
								data-row-title=""
								onClick={() => onOpen(row.path)}
								className="text-foreground flex items-center gap-1.5 text-left font-medium whitespace-nowrap"
							>
								{row.title}
								{isLocked ? (
									<Bot
										aria-label="Changed outside Kioku"
										className="text-attention size-3.5 shrink-0"
									>
										<title>Changed outside Kioku. Review the change to edit this row again.</title>
									</Bot>
								) : null}
							</button>
						</div>
						{/* Notion's Open on the hovered row's title */}
						<Button
							variant="solid"
							size="xs"
							tabIndex={-1}
							onClick={() => onOpen(row.path)}
							className="text-muted-foreground-1 absolute top-1/2 right-1.5 h-5 -translate-y-1/2 gap-1 px-1.5 text-[11px] opacity-0 transition-opacity duration-100 group-hover:opacity-100"
						>
							<ArrowUpRight />
							Open
						</Button>
					</>
				)}
			</td>
			{columns.map((property, i) => {
				const column = i + 1;
				const isEditing = editing?.column === column;
				const fades = !isEditing && !NO_FADE.has(property.type);
				return (
					<td
						key={property.name}
						data-cell={`${row.path}:${column}`}
						className={cell(column)}
						onPointerDown={() => onSelect({ path: row.path, column })}
					>
						<PropertyField
							property={property}
							value={row.properties[property.name]}
							row={{ folder, path: row.path }}
							schemas={schemas}
							variant="cell"
							readOnly={isLocked}
							isEditing={isEditing}
							initialText={isEditing ? editing.initialText : null}
							onEditingChange={(next) =>
								next ? onStartEditing({ path: row.path, column }, null) : onStopEditing()
							}
							onChange={(value) => onSetValue(row, property.name, value)}
							className={cn(
								'h-8 pl-2',
								fades ? cn(FADE, 'pr-4') : 'overflow-hidden pr-2',
								!COMPUTED_TYPES.has(property.type) && 'cursor-text',
								property.type === 'number' && 'justify-end'
							)}
						/>
					</td>
				);
			})}
			<td className={COLUMN_DIVIDER} />
		</tr>
	);
});

interface TTableRowProps {
	folder: string;
	row: TRow;
	columns: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	/** The row changed outside Kioku and waits for review, so its cells don't edit */
	isLocked: boolean;
	cursorColumn: number | null;
	editing: TEditing | null;
	onSelect: (cell: TCell) => void;
	onStartEditing: (cell: TCell, initialText: string | null) => void;
	onStopEditing: () => void;
	onSetValue: (row: TRow, name: string, value: unknown) => void;
	onRename: (row: TRow, title: string) => void;
	onOpen: (path: string) => void;
}

/** Renames the row's page; Enter or leaving saves, Escape keeps the title */
const TitleEditor: React.FC<{
	title: string;
	initialText: string | null;
	onCommit: (title: string | null) => void;
}> = (props) => {
	const { title, initialText, onCommit } = props;
	const [draft, setDraft] = React.useState(initialText ?? title);
	const doneRef = React.useRef(false);
	const commit = (cancel: boolean): void => {
		if (doneRef.current) {
			return;
		}
		doneRef.current = true;
		const next = draft.trim();
		onCommit(cancel || next === '' || next === title ? null : next);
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
			onBlur={() => commit(false)}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter') {
					commit(false);
				} else if (e.key === 'Escape') {
					commit(true);
				}
			}}
			className="text-foreground h-8 w-full bg-transparent text-sm font-medium outline-none"
		/>
	);
};
