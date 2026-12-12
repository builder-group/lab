import React from 'react';
import { Button } from '@/components';
import type { Row } from '@/environment';
import { cn } from '@/lib';
import {
	opensPage,
	PageIcon,
	useWorkspace,
	type TOpenMode,
	type TOpenPress,
	type TTypedTitle
} from '../../../workspace';
import { isComputedType, TITLE, type TProperty } from '../../database';
import { PropertyField } from '../../properties/PropertyField';
import { useIsViewReadOnly } from '../../read-only';
import { NewRow } from '../../rows/FootRow';
import { NameEditor } from '../parts/NameEditor';
import { RowName } from '../parts/RowName';
import { BODY_ROW, CELL_LINE, FROZEN_CLEAR, frozenCell, WRAPPED_CELL } from './table-classes';
import type { TCell, TEditing } from './TableGridCx';

/** One row of cells; only rows whose cursor or editor changes render again, so moving stays quick in big tables */
export const TableRow: React.FC<TTableRowProps> = React.memo((props) => {
	const {
		line,
		group,
		measureRef,
		folder,
		row,
		columns,
		firstColumn,
		lastColumn,
		frozen,
		isPeeked,
		openAs,
		wrapped,
		hasPageIcon,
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
	const workspace = useWorkspace();
	const isReadOnly = useIsViewReadOnly();
	// The frozen columns, those near the visible part, and always the selected cell's, so a move or an edit finds it
	const selected = (editing?.column ?? cursorColumn ?? 0) - 1;
	const frozenEnd = Math.max(frozen - 1, 0);
	const from = Math.max(selected >= 0 ? Math.min(firstColumn, selected) : firstColumn, frozenEnd);
	const to = Math.max(lastColumn, selected, frozenEnd - 1);
	const [rangeLeft, rangeRight] =
		rangeColumns == null ? [-1, -2] : rangeColumns.split(':').map(Number);
	const cell = (
		column: number
	): { 'data-cell': string; 'className': string; 'style'?: React.CSSProperties } => ({
		'data-cell': `${row.path}:${column}`,
		'className': cn(
			// Clear of the sticky header when the cursor scrolls a cell into view
			'h-(--content-table-row) scroll-mt-10 p-0',
			column > 0 && column >= frozen && FROZEN_CLEAR,
			CELL_LINE,
			// The ring marks the cell the keys are on, and the title being renamed in place; a value's editor floats over its
			// cell and covers it, so the ring doesn't show at the editor's round corners, see `SELECTED`
			(editing?.column === column ? column === 0 : cursorColumn === column) && SELECTED,
			column >= (rangeLeft ?? -1) && column <= (rangeRight ?? -2) && IN_RANGE,
			fillColumn === column && 'relative',
			frozenCell(column, frozen)?.className,
			// The fill handle of a frozen cell lies over the frozen cells beside it and below
			fillColumn === column && column < frozen && 'z-[2]'
		),
		'style': frozenCell(column, frozen)?.style
	});
	// A wrapped title keeps its lines, so Open lies over it rather than taking the end of one
	const isOpenInLine = !wrapped.has(TITLE);
	// Shift-click spans a range instead of editing or opening, as in a spreadsheet
	const onPress = (column: number) => (e: React.PointerEvent) => {
		// Never the browser's text selection across the rows
		if (e.shiftKey) {
			e.preventDefault();
		}
		onSelect({ path: row.path, group, column }, e.shiftKey);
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
			<td {...cell(0)} onPointerDown={onPress(0)} onClickCapture={keepShiftClick}>
				{editing?.column === 0 ? (
					// The icon stays and the text where it was, so renaming moves nothing, as in Notion
					<div className="flex h-(--content-table-row) items-center gap-1.5 pr-4 pl-2">
						{hasPageIcon ? <PageIcon path={row.path} className="shrink-0" /> : null}
						<NameEditor
							row={row}
							initialText={editing.initialText}
							// The title an emptied one keeps
							placeholder={workspace.tree.pageTitle(row.path)}
							onLeave={onStopEditing}
							onRename={(title) => onRename(row, title)}
							className="flex-1"
						/>
					</div>
				) : (
					<div className="flex items-center">
						{/*
						 * A click renames the row in place, as Notion's title cell does; ⌘-click and a middle click open it in a
						 * tab behind, and Open, ⌘Enter and the row's menu open it. One that can't be renamed opens
						 */}
						<div
							onClick={(e) =>
								e.metaKey || e.ctrlKey || isReadOnly
									? onOpen(row.path, e)
									: onStartEditing({ path: row.path, group, column: 0 }, null)
							}
							onMouseDown={(e) => {
								if (e.button === 1) {
									e.preventDefault();
								}
							}}
							onAuxClick={(e) => e.button === 1 && onOpen(row.path, e)}
							className={cn(
								'flex min-w-0 flex-1 items-center pr-4 pl-2',
								!isReadOnly && 'cursor-text',
								isOpenInLine ? cn('h-(--content-table-row)', FADE) : WRAPPED_CELL
							)}
						>
							<span
								data-row-title=""
								className={cn(
									'text-base-content flex items-center gap-1.5 text-left font-medium',
									isOpenInLine && 'whitespace-nowrap'
								)}
							>
								{hasPageIcon ? <PageIcon path={row.path} className="shrink-0" /> : null}
								<RowName path={row.path} />
							</span>
						</div>
						{/*
						 * Notion's Open on the hovered row's title, and on the title the keys are on. On the row the peek shows it
						 * reads Close and closes the peek, as every trigger closes what it opened. It takes the end of the title's
						 * line, so a long title fades out before it rather than running into it. A wrapped title keeps its lines, so
						 * there it lies over their end, on a plate of its own, as Notion's.
						 */}
						<Button
							variant="default"
							tabIndex={-1}
							data-row-open={openAs.mode}
							title={isPeeked ? 'Close the peek' : `Open in ${openAs.label.toLowerCase()}`}
							{...opensPage(
								(target, e) =>
									isPeeked && target === 'current-tab' ? workspace.peek(null) : onOpen(row.path, e),
								() => workspace.readAhead(row.path)
							)}
							className={cn(
								'text-muted control-small bg-base-100 shadow-card absolute top-1/2 right-1.5 -translate-y-1/2 px-1.5 opacity-0 transition-opacity duration-100 group-hover:opacity-100',
								isOpenInLine && 'group-hover:static group-hover:mx-1.5 group-hover:translate-y-0',
								// And while the keys are on the title, which ⌘Enter opens
								cursorColumn === 0 && 'opacity-100',
								cursorColumn === 0 && isOpenInLine && 'static mx-1.5 translate-y-0'
							)}
						>
							<openAs.icon />
							{isPeeked ? 'Close' : 'Open'}
						</Button>
					</div>
				)}
			</td>
			{[...columns.keys()].slice(0, to + 1).map((index) => {
				const property = columns[index];
				if (property == null || (index >= frozenEnd && index < from)) {
					// The columns scrolled past, as one cell
					return index === frozenEnd ? (
						<td key="before" colSpan={from - frozenEnd} className={CELL_LINE} />
					) : null;
				}
				const column = index + 1;
				const isEditing = editing?.column === column;
				const isWrapped = wrapped.has(property.name);
				const fades = !isEditing && !isWrapped && !NO_FADE.has(property.type);
				return (
					<td
						key={property.name}
						{...cell(column)}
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
								next ? onStartEditing({ path: row.path, group, column }, null) : onStopEditing()
							}
							onChange={(value) => onSetValue(row, property.name, value)}
							setup={setupOf(property)}
							className={cn(
								'pl-2',
								isWrapped && !isEditing ? WRAPPED_CELL : 'h-(--content-table-row)',
								fades ? cn(FADE, 'pr-4') : 'overflow-hidden pr-2',
								!isReadOnly && !isComputedType(property.type) && 'cursor-text',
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
	/** The key of the group it is listed in there, `null` without grouping */
	group: string | null;
	measureRef: (element: HTMLTableRowElement | null) => void;
	folder: string;
	row: Row;
	columns: TProperty[];
	/** The first and last of `columns` near the visible part, the only ones whose cells render beside the frozen */
	firstColumn: number;
	lastColumn: number;
	/** How many columns stay in place, see `frozenCell` */
	frozen: number;
	/** The row shows in the peek, so it is marked like Notion's */
	isPeeked: boolean;
	/** Where Open opens the row, whose icon it shows */
	openAs: TOpenMode;
	wrapped: ReadonlySet<string>;
	/** The page icon before the title, the view's Show page icon */
	hasPageIcon: boolean;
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
	onRename: (row: Row, title: TTypedTitle) => void;
	/** What a click on a worked-out value's cell opens, see `TPropertyFieldProps.setup` */
	setupOf: (property: TProperty) => React.ReactNode;
	onOpen: (path: string, press?: TOpenPress) => void;
}

// Long values run into the cell's right padding and fade out there, like titles elsewhere, instead of clipping
const FADE = 'overflow-hidden mask-fade-r';
// Types whose cells end in a button or align right, so they keep an ellipsis
const NO_FADE = new Set(['url', 'email', 'phone', 'number', 'checkbox']);

// Cells in a range and rows selected, tinted in the accent like Notion's, stronger in dark where a light tint
// disappears on the page, as the page's text selection is; mixed in oklab, since oklch turns a gray's hue pink
const IN_RANGE =
	'bg-[color:color-mix(in_oklab,var(--primary)_10%,var(--table-fill))]! dark:bg-[color:color-mix(in_oklab,var(--primary)_18%,var(--table-fill))]!';
const ROW_SELECTED =
	'[&>td]:bg-[color:color-mix(in_oklab,var(--primary)_10%,var(--table-fill))]! dark:[&>td]:bg-[color:color-mix(in_oklab,var(--primary)_18%,var(--table-fill))]!';

/*
 * The cell the keys are on: a 2px ring of the accent inside its lines, as Notion's and Numbers' selected cell and a
 * page table's selected cell (`kk-cell-selected`) draw it, over the peeked row's wash. Being edited, a value's editor
 * lifts over the cell as a surface of its own and a title keeps the ring with its caret, so editing reads apart without
 * a second color.
 */
const SELECTED = 'selected-ring!';

/**
 * An empty table's rows, as Notion's, which carry its columns' lines on though none is a page: "New page" in the first,
 * a target as wide as the row, then two blank ones
 */
export const EmptyRows: React.FC<{
	columns: TProperty[];
	/** How many columns stay in place, see `frozenCell` */
	frozen: number;
	onAdd: () => void;
}> = (props) => {
	const { columns, frozen, onAdd } = props;
	const isReadOnly = useIsViewReadOnly();
	const row = (name: React.ReactNode): React.ReactNode => {
		const pinned = frozenCell(0, frozen);
		return (
			<>
				<td
					style={pinned?.style}
					className={cn('h-(--content-table-row) p-0', CELL_LINE, pinned?.className)}
				>
					{name}
				</td>
				{columns.map((property, i) => {
					const pinned = frozenCell(i + 1, frozen);
					return (
						<td
							key={property.name}
							style={pinned?.style}
							className={cn(CELL_LINE, pinned?.className)}
						/>
					);
				})}
				<td />
			</>
		);
	};
	return (
		<>
			<tr
				className={cn(BODY_ROW, !isReadOnly && NEW_ROW)}
				// The button's own click too, as it bubbles
				onClick={isReadOnly ? undefined : onAdd}
			>
				{row(<NewRow className="hover:bg-transparent" />)}
			</tr>
			{[0, 1].map((blank) => (
				<tr key={blank} aria-hidden className={BODY_ROW}>
					{row(null)}
				</tr>
			))}
		</>
	);
};

// The hover fill over the cells' own, which stays opaque for what scrolls under the frozen ones
const NEW_ROW = 'hover:[&>td]:bg-[image:linear-gradient(var(--fill-hover),var(--fill-hover))]';

/** Room for the rows above or below the rendered ones, so the scroll bar covers the whole table */
export const Spacer: React.FC<{ height: number; columns: number }> = (props) => (
	<tr aria-hidden>
		<td colSpan={props.columns} style={{ height: props.height, padding: 0 }} />
	</tr>
);
