import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { useCanvasCx } from '@/modules/canvas/CanvasProvider';
import { currencySymbol, formatMoney, formatNumber, formatQuantity } from '@/modules/inspector/format';
import { MenuList, Popover } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { IconPlus, useShellCx } from '@/modules/shell';
import { AddField } from './AddField';
import { STATUS_LABEL, STATUS_ORDER, viewRowHeight, type TPartColumn, type TPartGroup, type TPartRow, type TViewRow } from './parts-model';
import { EDITABLE_COLUMNS, type TEditing } from './PartsListCx';
import { PartThumb, StatusGlyph } from './PartThumb';
import { RollPlan } from './RollPlan';

const HEADER_HEIGHT = 28;
const GROUP_HEIGHT = 36;
/** Where the add button sits in a group head: past the chevron, then roughly past the label and count */
const GROUP_ADD_LEFT = 44;
const OVERSCAN = 8;

const COLUMN_WIDTH: Record<Exclude<TPartColumn, 'name'>, number> = { status: 96, quantity: 64, each: 96, total: 92, placed: 164 };
const WIDE_COLUMNS: TPartColumn[] = ['name', 'status', 'quantity', 'each', 'total', 'placed'];
const NARROW_COLUMNS: TPartColumn[] = ['name', 'status', 'quantity', 'total'];
/** Below this the rare columns step aside, as they do beside the peek panel */
const WIDE_ENOUGH = 720;

const COLUMN_LABEL: Record<TPartColumn, string> = { name: 'Part', status: 'Status', quantity: 'Qty', each: 'Each', total: 'Total', placed: 'Placed' };
const RIGHT_ALIGNED: TPartColumn[] = ['quantity', 'each', 'total'];

function gridTemplate(columns: TPartColumn[]): string {
	const rest = columns.filter((column): column is Exclude<TPartColumn, 'name'> => column !== 'name').map((column) => `${String(COLUMN_WIDTH[column])}px`);
	return ['28px', 'minmax(120px, 1fr)', ...rest].join(' ');
}

/**
 * The table. Windowed, so 500 rows cost what 30 do. Every row is one fixed lane, and the keyboard lives on the grid
 * itself, with the cursor as state, so moving it never waits on focus changes between cells.
 */
export const PartsTable: React.FC = () => {
	const { partsList } = usePanels();
	const shell = useShellCx();
	const canvas = useCanvasCx();
	const view = useFeatureState(partsList.$view);
	const cursor = useFeatureState(partsList.$cursor);
	const selected = useFeatureState(partsList.$selected);
	const editing = useFeatureState(partsList.$editing);
	const sort = useFeatureState(partsList.$sort);
	const hint = useFeatureState(partsList.$hint);
	const wantsAddFocus = useFeatureState(partsList.$wantsAddFocus);
	const rightPanel = useFeatureState(shell.$rightPanel);

	const scrollerRef = React.useRef<HTMLDivElement>(null);
	const gridRef = React.useRef<HTMLDivElement>(null);
	const [scrollTop, setScrollTop] = React.useState(0);
	const [size, setSize] = React.useState({ width: 1000, height: 600 });
	const [isFocused, setIsFocused] = React.useState(false);
	/** The cell ring is for the keyboard. Someone using the mouse sees only the row. */
	const [isUsingKeyboard, setIsUsingKeyboard] = React.useState(false);
	const [hasSeenHelp, setHasSeenHelp] = React.useState(false);

	const columns = size.width >= WIDE_ENOUGH ? WIDE_COLUMNS : NARROW_COLUMNS;
	const template = gridTemplate(columns);
	const peekedPartId = rightPanel?.kind === 'peek' ? rightPanel.partId : null;

	// MARK: - Window

	React.useLayoutEffect(() => {
		const element = scrollerRef.current;
		if (element == null) {
			return;
		}
		const observer = new ResizeObserver(() => {
			setSize({ width: element.clientWidth, height: element.clientHeight });
		});
		observer.observe(element);
		setSize({ width: element.clientWidth, height: element.clientHeight });
		return () => {
			observer.disconnect();
		};
	}, []);

	const offsets = React.useMemo(() => {
		const list: number[] = [];
		let top = 0;
		for (const row of view) {
			list.push(top);
			top += viewRowHeight(row);
		}
		list.push(top);
		return list;
	}, [view]);
	const totalHeight = offsets[offsets.length - 1] ?? 0;

	const firstVisible = Math.max(0, lowerBound(offsets, scrollTop) - OVERSCAN);
	const lastVisible = Math.min(view.length, lowerBound(offsets, scrollTop + size.height) + OVERSCAN);

	const onScroll = (event: React.UIEvent<HTMLDivElement>): void => {
		setScrollTop(event.currentTarget.scrollTop);
	};

	// The cursor stays in view, with no animation, as it moves
	const cursorIndex = React.useMemo(() => (cursor != null ? view.findIndex((row) => row.key === cursor.key) : -1), [cursor, view]);
	React.useLayoutEffect(() => {
		const element = scrollerRef.current;
		if (element == null || cursorIndex < 0) {
			return;
		}
		const row = view[cursorIndex];
		const top = offsets[cursorIndex];
		if (row == null || top == null) {
			return;
		}
		const rowTop = top + HEADER_HEIGHT;
		const rowBottom = rowTop + viewRowHeight(row);
		const stickyGroup = 36;
		if (rowTop - stickyGroup < element.scrollTop + HEADER_HEIGHT) {
			element.scrollTop = Math.max(0, rowTop - HEADER_HEIGHT - stickyGroup);
		} else if (rowBottom > element.scrollTop + element.clientHeight) {
			element.scrollTop = rowBottom - element.clientHeight + 2;
		}
		// Only when the cursor moves, so that scrolling by hand doesn't jump back
		// eslint-disable-next-line react-hooks/exhaustive-deps -- `view` and `offsets` changing alone must not scroll
	}, [cursor?.key]);

	// MARK: - Focus

	const focusGrid = React.useCallback((): void => {
		gridRef.current?.focus({ preventScroll: true });
	}, []);

	const lastAddRequestRef = React.useRef(wantsAddFocus);
	React.useEffect(() => {
		if (wantsAddFocus === lastAddRequestRef.current) {
			return;
		}
		lastAddRequestRef.current = wantsAddFocus;
		const element = scrollerRef.current;
		const addIndex = view.findIndex((row) => row.type === 'add');
		const top = offsets[addIndex];
		if (element == null || top == null) {
			return;
		}
		// Into view only if it's out of view, so a field under a near group doesn't move the table
		const fieldTop = top + HEADER_HEIGHT;
		if (fieldTop < element.scrollTop + HEADER_HEIGHT || fieldTop + 34 > element.scrollTop + element.clientHeight) {
			element.scrollTop = Math.max(0, fieldTop + 34 - element.clientHeight + 40);
		}
		requestAnimationFrame(() => {
			element.querySelector<HTMLInputElement>('[data-add-input]')?.focus();
		});
	}, [wantsAddFocus, view, offsets]);

	// The grid takes focus when the view opens, so arrows and typing work at once
	React.useEffect(() => {
		if (partsList.takeFocusAddOnOpen()) {
			scrollerRef.current?.querySelector<HTMLInputElement>('[data-add-input]')?.focus();
		} else {
			focusGrid();
		}
	}, [focusGrid, partsList]);

	// A hint says its piece, then goes
	React.useEffect(() => {
		if (hint == null) {
			return;
		}
		const timer = window.setTimeout(() => {
			partsList.$hint.set(null);
		}, 5000);
		return () => {
			window.clearTimeout(timer);
		};
	}, [hint, partsList]);

	const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		// The shortcuts stand on top, so Esc is theirs first
		if (event.target !== gridRef.current || (event.key === 'Escape' && canvas.$isHelpOpen.value)) {
			return;
		}
		const isHandled = partsList.key(event, columns);
		if (isHandled) {
			event.preventDefault();
			event.stopPropagation();
			setIsUsingKeyboard(true);
		}
	};

	const isSelectionBarShown = selected.size > 1;
	const helpLine = !hasSeenHelp && isFocused && isUsingKeyboard ? 'Arrows move, Enter peeks. Numbers fill in, letters find a part. ? lists the keys.' : null;
	React.useEffect(() => {
		if (helpLine == null) {
			return;
		}
		const timer = window.setTimeout(() => {
			setHasSeenHelp(true);
		}, 5000);
		return () => {
			window.clearTimeout(timer);
		};
	}, [helpLine]);

	const line = hint ?? (isSelectionBarShown ? `${String(selected.size)} selected. Option+1, 2, 3 set status. Backspace removes. Esc clears.` : helpLine);
	React.useEffect(() => {
		partsList.$line.set(line);
		return () => {
			partsList.$line.set(null);
		};
	}, [line, partsList]);

	// MARK: - UI

	const rows: React.ReactNode[] = [];
	for (let index = firstVisible; index < lastVisible; index += 1) {
		const row = view[index];
		const top = offsets[index];
		if (row == null || top == null) {
			continue;
		}
		rows.push(
			<RowView
				activeColumn={cursor?.key === row.key ? cursor.column : null}
				columns={columns}
				editing={row.type === 'part' && editing?.partId === row.row.id ? editing : null}
				focusGrid={focusGrid}
				isFocused={isFocused}
				isUsingKeyboard={isUsingKeyboard}
				isPeeked={row.type === 'part' && row.row.id === peekedPartId}
				isSelected={row.type === 'part' && selected.has(row.row.id)}
				key={row.key}
				row={row}
				template={template}
				top={top}
			/>
		);
	}

	const sticky = currentGroup(view, offsets, scrollTop);

	return (
		<div className="relative min-h-0 flex-1">
			<div
				className="h-full overflow-y-auto"
				onScroll={onScroll}
				ref={scrollerRef}
			>
				<div
					aria-colcount={columns.length}
					aria-label="Parts list"
					aria-multiselectable
					aria-rowcount={view.length}
					className="relative outline-none!"
					data-testid="parts-table"
					data-work-surface
					onBlur={(event) => {
						setIsFocused(event.currentTarget.contains(event.relatedTarget));
					}}
					onPointerDown={() => {
						setIsUsingKeyboard(false);
					}}
					onFocus={() => {
						setIsFocused(true);
					}}
					onKeyDown={onKeyDown}
					ref={gridRef}
					role="grid"
					tabIndex={0}
				>
					<div
						className="bg-canvas border-line text-label text-ink-2 sticky top-0 z-20 grid items-center gap-x-3 border-b pr-4 pl-4 font-medium"
						role="row"
						style={{ gridTemplateColumns: template, height: HEADER_HEIGHT }}
					>
						<span />
						{columns.map((column) => (
							<button
								className={cn('hover:text-ink flex items-center gap-1 truncate', RIGHT_ALIGNED.includes(column) ? 'justify-end' : 'justify-start', column === 'placed' && 'pl-2')}
								data-testid={`column-${column}`}
								key={column}
								onClick={() => {
									partsList.cycleSort(column);
									focusGrid();
								}}
								role="columnheader"
								tabIndex={-1}
								type="button"
							>
								{COLUMN_LABEL[column]}
								{sort?.column === column ? <span className="mono-tabular">{sort.isDescending ? '↓' : '↑'}</span> : null}
							</button>
						))}
					</div>
					{sticky != null ? (
						<div
							className="sticky z-10 h-0"
							style={{ top: HEADER_HEIGHT, transform: `translateY(${String(sticky.pushUp)}px)` }}
						>
							<GroupRowView
								activeColumn={null}
								columns={columns}
								group={sticky.group}
								isFocused={false}
								template={template}
							/>
						</div>
					) : null}
					<div
						className="relative"
						style={{ height: totalHeight }}
					>
						{rows}
					</div>
				</div>
				<RollPlan
					focusGrid={focusGrid}
					template={template}
				/>
				{!view.some((row) => row.type === 'part') ? <NothingMatches /> : null}
			</div>
		</div>
	);
};

function lowerBound(sorted: number[], value: number): number {
	let low = 0;
	let high = sorted.length - 1;
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((sorted[middle] ?? 0) < value) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	return low;
}

/** The group head that has scrolled past the top, so it can stay pinned there */
function currentGroup(view: TViewRow[], offsets: number[], scrollTop: number): { group: TPartGroup; pushUp: number } | null {
	let found: TPartGroup | null = null;
	for (let index = 0; index < view.length; index += 1) {
		const top = offsets[index] ?? 0;
		const row = view[index];
		if (row?.type !== 'group') {
			continue;
		}
		if (top >= scrollTop) {
			// The next head pushes the pinned one out of the way as it arrives
			return found != null ? { group: found, pushUp: Math.min(0, top - scrollTop - GROUP_HEIGHT) } : null;
		}
		found = row.group;
	}
	return found != null ? { group: found, pushUp: 0 } : null;
}

const NothingMatches: React.FC = () => {
	const { partsList } = usePanels();

	return (
		<div className="text-body text-ink-2 px-4 py-6 text-center">
			Nothing matches this filter.{' '}
			<button
				className="text-ink underline underline-offset-2"
				onClick={() => {
					partsList.clearFilter();
				}}
				type="button"
			>
				Clear it
			</button>
		</div>
	);
};

// MARK: - Rows

const RowView: React.FC<TRowViewProps> = React.memo(function RowView(props) {
	const { row, top, template, columns, activeColumn, editing, isSelected, isPeeked, isFocused, isUsingKeyboard, focusGrid } = props;
	const { partsList } = usePanels();

	const style: React.CSSProperties = { transform: `translateY(${String(top)}px)` };

	switch (row.type) {
		case 'group':
			return (
				<div
					className="absolute inset-x-0 top-0"
					style={style}
				>
					<GroupRowView
						activeColumn={activeColumn}
						columns={columns}
						group={row.group}
						isFocused={isFocused}
						template={template}
					/>
				</div>
			);
		case 'add':
			return (
				<div
					className="absolute inset-x-0 top-0 h-[34px] pr-4 pl-4"
					data-testid="add-row"
					style={style}
				>
					<AddField
						category={row.category}
						className="h-full"
						onAdded={() => undefined}
						onLeave={() => {
							partsList.$addingIn.set(null);
							focusGrid();
						}}
						partsList={partsList}
						status={row.status}
					/>
				</div>
			);
		case 'part':
			return (
				<PartRowView
					activeColumn={activeColumn}
					columns={columns}
					editing={editing}
					focusGrid={focusGrid}
					isFocused={isFocused}
					isPeeked={isPeeked}
					isSelected={isSelected}
					isUsingKeyboard={isUsingKeyboard}
					row={row.row}
					rowKey={row.key}
					style={style}
					template={template}
				/>
			);
	}
});

interface TRowViewProps {
	row: TViewRow;
	top: number;
	template: string;
	columns: TPartColumn[];
	activeColumn: TPartColumn | null;
	editing: TEditing | null;
	isSelected: boolean;
	isPeeked: boolean;
	isFocused: boolean;
	isUsingKeyboard: boolean;
	focusGrid: () => void;
}

const GroupRowView: React.FC<TGroupRowViewProps> = (props) => {
	const { group, template, columns, activeColumn, isFocused } = props;
	const { partsList } = usePanels();

	return (
		<div
			className={cn('group/head bg-canvas relative grid h-[36px] items-end gap-x-3 pr-4 pb-1.5 pl-4', activeColumn != null && isFocused && 'bg-hover')}
			data-testid={`group-${group.key}`}
			role="row"
			style={{ gridTemplateColumns: template, '--group-add': `${String(GROUP_ADD_LEFT + group.label.length * 7 + String(group.count).length * 7)}px` } as React.CSSProperties}
		>
			<button
				aria-expanded={!group.isCollapsed}
				aria-label={group.isCollapsed ? `Open ${group.label}` : `Fold ${group.label}`}
				className="text-ink-2 hover:text-ink col-span-2 flex items-center gap-1.5 text-left"
				onClick={() => {
					partsList.toggleCollapsed(group.key);
				}}
				tabIndex={-1}
				type="button"
			>
				<svg
					aria-hidden
					className={cn('shrink-0 transition-transform [transition-duration:var(--duration-fast)]', group.isCollapsed && '-rotate-90')}
					fill="currentColor"
					height="8"
					viewBox="0 0 8 8"
					width="8"
				>
					<path d="M1 2.25h6L4 6Z" />
				</svg>
				<span className="text-ui text-ink font-semibold">{group.label}</span>
				<span className="mono-tabular text-micro text-ink-2">{group.count}</span>
			</button>
			<button
				aria-label={`Add a part to ${group.label}`}
				className="text-ink-2 hover:text-ink hover:bg-hover absolute top-[10px] left-[calc(var(--group-add)+4px)] grid size-[20px] place-items-center rounded-sm opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100"
				data-testid="group-add"
				onClick={() => {
					partsList.addInGroup(group.key);
				}}
				tabIndex={-1}
				title="Add a part here"
				type="button"
			>
				<IconPlus size={12} />
			</button>
			<div
				className="mono-tabular text-ui text-ink-2 justify-self-end whitespace-nowrap"
				data-testid="group-subtotal"
				style={{ gridColumn: `3 / ${String(columns.indexOf('total') + 3)}` }}
			>
				<Subtotal group={group} />
			</div>
		</div>
	);
};

interface TGroupRowViewProps {
	group: TPartGroup;
	template: string;
	columns: TPartColumn[];
	activeColumn: TPartColumn | null;
	isFocused: boolean;
}

const Subtotal: React.FC<{ group: TPartGroup }> = (props) => {
	const { group } = props;
	const money = group.subtotals.map((subtotal) => formatMoney(subtotal.amount, subtotal.currency)).join(' + ');
	if (money === '' && group.unpriced === 0) {
		return null;
	}
	if (money === '') {
		return <span>no prices</span>;
	}
	return (
		<span>
			{money}
			{group.unpriced > 0 ? <span>, {group.unpriced} with no price</span> : null}
		</span>
	);
};

const PartRowView: React.FC<TPartRowViewProps> = (props) => {
	const { row, rowKey, style, template, columns, activeColumn, editing, isSelected, isPeeked, isFocused, isUsingKeyboard, focusGrid } = props;
	const { partsList } = usePanels();
	const shell = useShellCx();
	const pressRef = React.useRef<{ x: number; y: number } | null>(null);

	const columnOf = (target: EventTarget): TPartColumn | null => {
		const cell = (target as HTMLElement).closest<HTMLElement>('[data-column]');
		return (cell?.dataset['column'] as TPartColumn | undefined) ?? null;
	};

	const onPointerDown = (event: React.PointerEvent): void => {
		if ((event.target as HTMLElement).closest('input') != null) {
			return;
		}
		pressRef.current = { x: event.clientX, y: event.clientY };
		if (!event.metaKey && !event.shiftKey) {
			shell.drag.begin(event, { type: 'list-part', partId: row.id }, row.definition);
		}
	};

	const onClick = (event: React.MouseEvent): void => {
		const press = pressRef.current;
		if ((event.target as HTMLElement).closest('input') != null || (press != null && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 4)) {
			return;
		}
		focusGrid();
		const column = columnOf(event.target) ?? 'name';
		partsList.clickRow(rowKey, EDITABLE_COLUMNS.includes(column) ? column : 'name', { shiftKey: event.shiftKey, metaKey: event.metaKey || event.ctrlKey });
		if (event.shiftKey || event.metaKey || event.ctrlKey) {
			return;
		}
		// A value opens where it is. The rest of the row opens the peek.
		switch (column) {
			case 'status':
				partsList.$editing.set({ partId: row.id, column: 'status', seed: null });
				break;
			case 'quantity':
			case 'each':
				partsList.startEdit(null);
				break;
			case 'total':
				if (row.status === 'bought' || row.pricePaid != null) {
					partsList.startEdit(null);
				} else {
					shell.openRight({ kind: 'peek', partId: row.id });
				}
				break;
			case 'name':
			case 'placed':
				shell.openRight({ kind: 'peek', partId: row.id });
				break;
		}
	};

	const showsCursor = activeColumn != null;

	return (
		<div
			aria-selected={isSelected || isPeeked}
			className={cn(
				'group/row border-line absolute inset-x-0 top-0 grid h-[34px] items-center gap-x-3 border-b pr-4 pl-4',
				isSelected || isPeeked ? 'bg-accent-tint' : 'hover:bg-hover',
				showsCursor && isFocused && !isSelected && !isPeeked && 'bg-hover'
			)}
			data-part-id={row.id}
			data-testid="part-row"
			onClick={onClick}
			onContextMenu={(event) => {
				event.preventDefault();
				// Acts on the selection when this row is in it, and otherwise on this row alone
				if (!isSelected) {
					partsList.clearSelection();
					partsList.clickRow(rowKey, 'name', { shiftKey: false, metaKey: false });
				}
				shell.openContextMenu({
					x: event.clientX,
					y: event.clientY,
					items: [
						{
							label: 'Open',
							keys: '↩',
							onPick: () => {
								shell.openRight({ kind: 'peek', partId: row.id });
							}
						},
						'separator',
						...(['needed', 'ordered', 'bought'] as const).map((status, index) => ({
							label: { needed: 'Needed', ordered: 'Ordered', bought: 'Bought' }[status],
							keys: `⌥${String(index + 1)}`,
							onPick: () => {
								partsList.setStatus(status);
							}
						})),
						'separator',
						{
							label: 'Remove from the list',
							keys: '⌫',
							isDisabled: row.placed > 0,
							onPick: () => {
								partsList.removeTargets();
							}
						}
					]
				});
			}}
			onDoubleClick={(event) => {
				if (columnOf(event.target) === 'name') {
					partsList.startEdit(null);
				}
			}}
			onPointerDown={onPointerDown}
			role="row"
			style={{ ...style, gridTemplateColumns: template }}
		>
			{showsCursor ? (
				<span
					aria-hidden
					className="bg-accent-strong absolute top-0 bottom-0 left-0 w-[2px]"
				/>
			) : null}
			<PartThumb
				definition={row.definition}
				origin={row.part.origin}
			/>
			{columns.map((column) => (
				<Cell
					column={column}
					columns={columns}
					editing={editing?.column === column ? editing : null}
					focusGrid={focusGrid}
					isActive={activeColumn === column && isFocused && isUsingKeyboard}
					key={column}
					row={row}
				/>
			))}
		</div>
	);
};

interface TPartRowViewProps {
	row: TPartRow;
	rowKey: string;
	style: React.CSSProperties;
	template: string;
	columns: TPartColumn[];
	activeColumn: TPartColumn | null;
	editing: TEditing | null;
	isSelected: boolean;
	isPeeked: boolean;
	isFocused: boolean;
	isUsingKeyboard: boolean;
	focusGrid: () => void;
}

// MARK: - Cells

const Cell: React.FC<TCellProps> = (props) => {
	const { column, row, columns, editing, isActive, focusGrid } = props;
	const isRight = RIGHT_ALIGNED.includes(column);
	const isMono = column === 'quantity' || column === 'each' || column === 'total';

	return (
		<div
			className={cn('text-body relative flex h-full min-w-0 items-center', isRight && 'justify-end', isMono && 'mono-tabular', column === 'placed' && 'pl-2')}
			data-column={column}
			data-testid={`cell-${column}`}
			role="gridcell"
		>
			{isActive && editing == null ? (
				<span
					aria-hidden
					className="border-accent-strong pointer-events-none absolute -inset-x-1.5 inset-y-[5px] rounded-sm border"
					data-testid="active-cell"
				/>
			) : null}
			{editing != null && column !== 'status' ? (
				<CellEditor
					column={column}
					columns={columns}
					editing={editing}
					focusGrid={focusGrid}
					row={row}
				/>
			) : (
				<CellValue
					column={column}
					row={row}
				/>
			)}
			{editing != null && column === 'status' ? <StatusMenu focusGrid={focusGrid} row={row} /> : null}
		</div>
	);
};

interface TCellProps {
	column: TPartColumn;
	row: TPartRow;
	columns: TPartColumn[];
	editing: TEditing | null;
	isActive: boolean;
	focusGrid: () => void;
}

const CellValue: React.FC<{ column: TPartColumn; row: TPartRow }> = (props) => {
	const { column, row } = props;

	switch (column) {
		case 'name':
			return (
				<span
					className="text-ink truncate"
					title={row.definition.brand != null ? `${row.definition.brand} ${row.name}` : row.name}
				>
					{row.name}
				</span>
			);
		case 'status':
			return (
				<span className={cn('flex items-center gap-1.5', row.status === 'needed' ? 'text-ink-2' : 'text-ink')}>
					<StatusGlyph status={row.status} />
					{STATUS_LABEL[row.status]}
				</span>
			);
		case 'quantity':
			return (
				<span
					className="text-ink truncate"
					title={quantityTitle(row)}
				>
					{!row.isQuantityComplete ? '≥ ' : row.isEstimate ? '≈ ' : ''}
					{formatQuantity(row.quantity, row.unit)}
				</span>
			);
		case 'each':
			return row.unitPrice != null ? <span className="text-ink-2 truncate">{formatMoney(row.unitPrice.amount, row.unitPrice.currency)}</span> : <span className="text-ink-3 group-hover/row:text-ink-2 truncate">Add price</span>;
		case 'total':
			return row.total != null ? (
				<span
					className={cn('text-ink truncate', row.pricePaid == null && row.status === 'bought' && 'decoration-ink-3 underline decoration-dotted underline-offset-2')}
					title={totalTitle(row)}
				>
					{formatMoney(row.total.amount, row.total.currency)}
				</span>
			) : (
				<span
					className="text-ink-2"
					title={totalTitle(row)}
				>
					?
				</span>
			);
		case 'placed':
			return <span className={cn('truncate', row.placedKind === 'not-placed' ? 'text-ink font-medium' : row.placedKind === 'list-only' ? 'text-ink-3' : 'text-ink-2')}>{row.placedLabel}</span>;
	}
};

function quantityTitle(row: TPartRow): string | undefined {
	if (!row.isQuantityComplete) {
		return 'At least this much. It rests on something unknown, such as a connection with no length.';
	}
	return row.isEstimate ? 'Estimated from lengths drawn on the canvas. Confirm the lengths to settle it.' : undefined;
}

function totalTitle(row: TPartRow): string | undefined {
	if (row.pricePaid != null) {
		return 'What was paid in all';
	}
	if (row.total == null) {
		return row.gaps.includes('ambiguous-roll-price') ? 'This is sold in several roll lengths, so one price cannot say what the rolls cost.' : 'No price yet, so this line is not in the total.';
	}
	return row.status === 'bought' ? 'Bought, and what you paid is not entered. Type it here.' : undefined;
}

const CellEditor: React.FC<TCellEditorProps> = (props) => {
	const { column, row, columns, editing, focusGrid } = props;
	const { partsList } = usePanels();
	const ref = React.useRef<HTMLInputElement>(null);
	const isDoneRef = React.useRef(false);
	const [hasError, setHasError] = React.useState(false);

	const initial = editing.seed ?? rawValue(column, row);

	React.useLayoutEffect(() => {
		const input = ref.current;
		if (input == null) {
			return;
		}
		input.focus({ preventScroll: true });
		if (editing.seed == null) {
			input.select();
		} else {
			input.setSelectionRange(input.value.length, input.value.length);
		}
	}, [editing.seed]);

	const finish = (move: 'tab' | 'shift-tab' | 'enter'): void => {
		const isCommitted = partsList.commitEdit(ref.current?.value ?? '', move, columns);
		if (isCommitted) {
			isDoneRef.current = true;
			focusGrid();
		} else {
			setHasError(true);
		}
	};

	return (
		<input
			aria-invalid={hasError}
			aria-label={COLUMN_LABEL[column]}
			autoComplete="off"
			className={cn(
				'bg-control text-body text-ink absolute -inset-x-1.5 inset-y-[4px] min-w-0 rounded-sm border px-1.5 outline-none!',
				hasError ? 'border-error' : 'border-accent-strong',
				RIGHT_ALIGNED.includes(column) && 'mono-tabular text-right'
			)}
			data-testid="cell-editor"
			defaultValue={initial}
			onBlur={() => {
				if (isDoneRef.current) {
					return;
				}
				isDoneRef.current = true;
				if (!partsList.commitEdit(ref.current?.value ?? '', 'none', columns)) {
					partsList.cancelEdit();
				}
			}}
			onChange={() => {
				setHasError(false);
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				switch (event.key) {
					case 'Enter':
						event.preventDefault();
						finish('enter');
						break;
					case 'Tab':
						event.preventDefault();
						finish(event.shiftKey ? 'shift-tab' : 'tab');
						break;
					case 'Escape':
						event.preventDefault();
						isDoneRef.current = true;
						partsList.cancelEdit();
						partsList.$hint.set(null);
						focusGrid();
						break;
					default:
				}
			}}
			ref={ref}
		/>
	);
};

interface TCellEditorProps {
	column: TPartColumn;
	row: TPartRow;
	columns: TPartColumn[];
	editing: TEditing;
	focusGrid: () => void;
}

/** What a cell holds when opened, for typing over */
function rawValue(column: TPartColumn, row: TPartRow): string {
	switch (column) {
		case 'name':
			return row.name;
		case 'quantity':
			return formatNumber(row.quantity, 3).replace(/,/g, '');
		case 'each':
			return row.unitPrice != null ? `${currencySymbolIfOther(row.unitPrice.currency)}${row.unitPrice.amount.toFixed(2)}` : '';
		case 'total':
			return row.pricePaid != null ? row.pricePaid.amount.toFixed(2) : '';
		case 'status':
		case 'placed':
			return '';
	}
}

/** The price field leaves the usual currency out, so typing over it needs only the number */
function currencySymbolIfOther(currency: string): string {
	return currency === 'EUR' ? '' : currencySymbol(currency);
}

const StatusMenu: React.FC<{ row: TPartRow; focusGrid: () => void }> = (props) => {
	const { row, focusGrid } = props;
	const { partsList } = usePanels();
	const anchorRef = React.useRef<HTMLSpanElement>(null);

	const close = (): void => {
		partsList.cancelEdit();
		focusGrid();
	};

	return (
		<>
			<span
				className="absolute inset-0"
				ref={anchorRef}
			/>
			<Popover
				anchorRef={anchorRef}
				label="Status"
				onClose={close}
				testId="status-menu"
				width={150}
			>
				<MenuList
					items={STATUS_ORDER.map((status, index) => ({ id: status, label: STATUS_LABEL[status], glyph: <StatusGlyph status={status} />, keyHint: String(index + 1) }))}
					label="Status"
					onPick={(status) => {
						partsList.setStatus(status);
						focusGrid();
					}}
					selected={row.status}
				/>
			</Popover>
		</>
	);
};
