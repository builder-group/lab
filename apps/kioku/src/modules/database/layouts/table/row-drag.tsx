import React from 'react';
import {
	Button,
	CARRIED,
	Checkbox,
	DragHandle,
	GUTTER_BUTTON,
	GutterHint,
	PlusIcon,
	Tooltip
} from '@/components';
import { commands, type Row, type RowPage, type RowQuery } from '@/environment';
import { cn } from '@/lib';
import { baseName, useWorkspace } from '../../../workspace';
import type { TProperty } from '../../database';
import { isMovableGroup, movedValue } from '../../rows/row-order';
import {
	groupKeyAt,
	groupSpanAt,
	rowDropAt,
	rowIndex,
	rowsAt,
	withLanded,
	type TRowDropAt,
	type TRowItem
} from '../../rows/row-window';
import type { TRowDrop, TRowOrder } from '../../rows/use-row-order';
import { usePointerDrag, type TPointerDrag } from '../../use-pointer-drag';

/*
 * Notion's ⋮⋮ beside a hovered row drags it, with the other selected rows when it is one of them, and a click on it
 * opens the row's menu. A drop line shows where they land; the drop writes the view's order (`useRowOrder`) and,
 * in another group, gives them its value, as a board's card gets its column's.
 */
export function useRowDrag(options: TRowDragOptions): TRowDrag {
	const {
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
		lineOf,
		onSetValue,
		onSelectRows,
		onCarry,
		onRowMenu,
		onLand
	} = options;
	const workspace = useWorkspace();
	const [dropLine, setDropLine] = React.useState<number | null>(null);
	const drag = usePointerDrag<TCarried>({
		isStartedOnItself: true,
		onStart: (item) => onCarry(item.rows.map((row) => row.path)),
		onMove: (item, _x, y) => setDropLine(dropAt(item, y)?.top ?? null),
		onDrop: (item, _x, y) => {
			setDropLine(null);
			const at = dropAt(item, y);
			if (at != null) {
				dropRows(item, at.target);
			}
		},
		onCancel: () => setDropLine(null)
	});

	// The rows a press on the row's handle carries: the selected ones in their order when it is one of them
	const carriedRows = (row: Row): Row[] =>
		selected.has(row.path) ? rowsAt(page, selected) : [row];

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
			(row) => groupKeyAt(page.groups, rowIndex(page, row.path, item.group)) === target.key
		);
		// The line shows only where the rows would move to
		const own = item.rows.length === 1 ? lineOf(item.rows[0]?.path ?? '', item.group) : -1;
		const isInPlace = isWithin && own >= 0 && (line === own || line === own + 1);
		// Into another group or sub-group, the rows take its values, which each property must allow
		const canMove = item.rows.every((row) => {
			const from = groupSpanAt(page.groups, rowIndex(page, row.path, item.group));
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

	// What the rows with the file names `moved` landing at `target` write in the view's order
	const dropOf = (
		moved: string[],
		target: TRowDropAt,
		nameOf: (row: Row) => string = (row) => baseName(row.path)
	): TRowDrop => {
		const fetchedEnd = page.offset + page.rows.length;
		const from = Math.max(target.start, page.offset);
		const run = {
			names: page.rows
				.slice(from - page.offset, Math.min(target.end, fetchedEnd) - page.offset)
				.map(nameOf),
			isFromStart: page.offset <= target.start,
			isToEnd: fetchedEnd >= target.end
		};
		return {
			moved,
			run,
			at: Math.max(0, Math.min(run.names.length, target.before - from)),
			// The rows from the first through those fetched, read again, as a scrolled table holds only its window
			widen: async () => {
				const wide = await commands.queryRows(workspace.root, {
					...query,
					offset: 0,
					limit: fetchedEnd
				});
				const names = wide.rows.map((row) => baseName(row.path));
				const end = Math.min(target.end, names.length);
				return {
					run: {
						names: names.slice(target.start, end),
						isFromStart: true,
						isToEnd: end >= target.end
					},
					at: target.before - target.start
				};
			}
		};
	};

	const dropRows = ({ rows, group }: TCarried, target: TRowDropAt): void => {
		const drop = dropOf(
			rows.map((row) => baseName(row.path)),
			target
		);
		const moving = rows.filter(
			(row) => groupKeyAt(page.groups, rowIndex(page, row.path, group)) !== target.key
		);
		// Within a sorted group the drop asks to remove the sort; into another group it only gives the group's value
		if (rowOrder.isSorted && !moving.length) {
			rowOrder.place(drop);
			return;
		}
		// The rows' values and the order, which the view saves a moment later, undo as one
		workspace.history.joinNext();
		const values = new Map<string, Record<string, unknown>>();
		const give = (row: Row, name: string, value: unknown): void => {
			values.set(row.path, { ...values.get(row.path), [name]: value });
			onSetValue(row, name, value);
		};
		for (const row of moving) {
			const from = groupSpanAt(page.groups, rowIndex(page, row.path, group));
			const fromGroup = from?.group.value ?? null;
			const toGroup = target.group?.value ?? null;
			if (isMovableGroup(groupProperty) && fromGroup !== toGroup) {
				const value = row.properties[groupName];
				const title = target.group?.title ?? null;
				give(row, groupName, movedValue(groupProperty, value, fromGroup, toGroup, title));
			}
			const fromSub = from?.sub?.value ?? null;
			const toSub = target.sub?.value ?? null;
			if (target.sub != null && isMovableGroup(subGroupProperty) && fromSub !== toSub) {
				const value = row.properties[subGroupName];
				const title = target.sub.title ?? null;
				give(row, subGroupName, movedValue(subGroupProperty, value, fromSub, toSub, title));
			}
		}
		if (!rowOrder.isSorted) {
			// The rows show where they were dropped, in their new group with its value, until Rust's rows arrive
			const landed = withLanded(
				page,
				rows.map((row) => row.path),
				target,
				values,
				{
					groups: query.groupBy?.hideEmpty === true,
					subGroups: query.subGroupBy?.hideEmpty === true
				}
			);
			if (landed != null) {
				onLand(landed);
			}
			rowOrder.place(drop);
		}
	};

	// The row at `path`, just named where the view holds it, see `useHeldRow`, stays there in a view without a sort
	const keepPlace = (path: string): void => {
		// The rows can be those read before its file had the name
		const isIt = (row: Row): boolean => workspace.paths.latestPath(row.path) === path;
		const before = rowIndex(page, page.rows.find(isIt)?.path ?? path);
		if (before < 0 || rowOrder.isSorted) {
			return;
		}
		const span = groupSpanAt(page.groups, before);
		const target = {
			group: span?.group ?? null,
			sub: span?.sub ?? null,
			key: span?.key ?? null,
			start: span?.start ?? 0,
			end: span?.end ?? page.matching,
			before
		};
		onLand(page);
		const name = baseName(path);
		rowOrder.place(dropOf([name], target, (row) => (isIt(row) ? name : baseName(row.path))));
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
			rect.bottom,
			handle
		);
	};

	return {
		canDrag: rowOrder.canOrder,
		drag,
		dropLine,
		start: (row, group, event) => drag.start({ rows: carriedRows(row), group }, event),
		openRowMenu,
		keepPlace
	};
}

interface TRowDragOptions {
	/** The rows' query, which a drop reads the rows above the fetched ones by */
	query: RowQuery;
	page: RowPage;
	items: TRowItem[];
	selected: ReadonlySet<string>;
	rowOrder: TRowOrder;
	groupProperty: TProperty | undefined;
	groupName: string;
	subGroupProperty: TProperty | undefined;
	subGroupName: string;
	/** The box around the rows, which the drop line is placed in */
	rowsRef: React.RefObject<HTMLElement | null>;
	/** The rows' sideways scrolling, which holds their lines */
	scrollRef: React.RefObject<HTMLElement | null>;
	/** The line a row's path is on among the table's lines, in the group of a key, `-1` for none */
	lineOf: (path: string, group: string | null) => number;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	onSelectRows: (paths: ReadonlySet<string>) => void;
	/** Rows are carried from now on, see `TableGridCx.carry` */
	onCarry: (paths: string[]) => void;
	onRowMenu: (paths: string[], x: number, y: number, owner: Element) => void;
	/** Shows the rows as a drop put them, until the rows read in the view's new order arrive */
	onLand: (page: RowPage) => void;
}

interface TRowDrag {
	/** Whether the view's rows can be dragged into an order */
	canDrag: boolean;
	drag: TPointerDrag<TCarried>;
	/** Where the drop line shows in the rows' box, `null` for none */
	dropLine: number | null;
	/** Starts dragging `row` out of the group of the key `group`, with the selected rows when it is one of them */
	start: (row: Row, group: string | null, event: React.PointerEvent<HTMLElement>) => void;
	openRowMenu: (row: Row, handle: HTMLElement) => void;
	/** Keeps the row at `path`, which was just named, where it shows, as the view's order */
	keepPlace: (path: string) => void;
}

/** Rows a press on a handle carries */
export interface TCarried {
	rows: Row[];
	/** The key of the group the handle's row is listed in there, for a row in several */
	group: string | null;
}

/**
 * The gutter left of the rows, as Notion's: a hovered row's +, which adds a row below it, its ⋮⋮, then its checkbox
 * where the table has them, every row's while some are ticked. They tick rows into the selection the floating bar acts
 * on; Shift-click ticks every row from the one ticked last. A view block has no checkboxes, its left being the page's
 * margin.
 */
export const RowGutter: React.FC<{
	rows: { row: Row; line: number; top: number; height: number }[];
	canTick: boolean;
	hoveredLine: number | null;
	onHover: (line: number) => void;
	selected: ReadonlySet<string>;
	onTick: (path: string, isShift: boolean) => void;
	rowDrag: TRowDrag;
	/** The key of the group a line's row is listed in there */
	groupOf: (line: number) => string | null;
	/** Adds a row below `row` on `line`, with the caret in its name */
	onAddBelow: (row: Row, line: number) => void;
}> = (props) => {
	const { rows, canTick, hoveredLine, onHover, selected, onTick, rowDrag, groupOf, onAddBelow } =
		props;
	const workspace = useWorkspace();
	const { canDrag, drag } = rowDrag;
	if (!canTick && !canDrag) {
		return null;
	}
	return (
		// With ticks within the margin of a database beside its peek; without, a view in a page, under the blocks' + and ⋮⋮
		<div className={cn('absolute top-0', canTick ? '-left-17 w-17' : '-left-13 w-13')}>
			{rows.map(({ row, line, top, height }) => (
				<div
					key={line}
					style={{ top, height }}
					className="absolute inset-x-0"
					onPointerEnter={() => onHover(line)}
				>
					{canDrag && hoveredLine === line && drag.dragging == null ? (
						<div className="absolute top-1.5 left-0 flex">
							<Tooltip content={<GutterHint lines={[['Click', 'to add below']]} />}>
								<Button
									variant="bare"
									size="auto"
									aria-label="Add a row below"
									className={cn(GUTTER_BUTTON, 'w-(--h-handle)')}
									onClick={() => onAddBelow(row, line)}
								>
									<PlusIcon className="size-icon-base" />
								</Button>
							</Tooltip>
							<DragHandle
								onPointerDown={(e) => rowDrag.start(row, groupOf(line), e)}
								onClick={(e) => rowDrag.openRowMenu(row, e.currentTarget)}
								onContextMenu={(e) => {
									e.preventDefault();
									rowDrag.openRowMenu(row, e.currentTarget);
								}}
							/>
						</div>
					) : null}
					{canTick && (selected.size > 0 || hoveredLine === line) ? (
						<div className="absolute inset-y-0 right-0 flex w-8 items-center justify-center">
							<Checkbox
								aria-label={`Select ${workspace.tree.pageTitle(row.path)}`}
								checked={selected.has(row.path)}
								onClick={(e) => {
									e.preventDefault();
									onTick(row.path, e.shiftKey);
								}}
							/>
						</div>
					) : null}
				</div>
			))}
		</div>
	);
};

/**
 * The rows being dragged, as Notion's faded copy under the pointer: those on screen, cloned from the table in `from`
 * with its columns' widths and sideways scroll, kept where the pointer took them
 */
export const CarriedRows: React.FC<{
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
			className={cn('pointer-events-none fixed z-(--z-drag) overflow-hidden', CARRIED)}
		/>
	);
};
