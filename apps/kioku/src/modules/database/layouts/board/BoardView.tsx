import { useCompute } from 'feature-react/state';
import React from 'react';
import {
	Button,
	CARRIED,
	ContentRow,
	DROP_LINE,
	EllipsisIcon,
	EyeIcon,
	EyeOffIcon,
	IconButton,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverTrigger,
	tellError,
	tryOrTell
} from '@/components';
import type { OptionColor, Row, RowGroup, RowPage, RowQuery } from '@/environment';
import { useWhileShown } from '@/hooks';
import { cn } from '@/lib';
import {
	baseName,
	pageName,
	useShownTitle,
	useWorkspace,
	type TOpenPress,
	type TTypedTitle
} from '../../../workspace';
import { isManyValued, type TDatabaseSchema, type TProperty, type TView } from '../../database';
import { optionColor, optionStyle } from '../../properties/option-colors';
import { OptionPopover, optionsOf, tellingEdit, type TViews } from '../../properties/PropertyMenu';
import { useIsViewReadOnly } from '../../read-only';
import { GroupHeader, groupKey, GroupLabel } from '../../rows/GroupHeader';
import { isMovableGroup, movedValue } from '../../rows/row-order';
import { SELECTED_CARD, useCardPick } from '../../rows/row-selection';
import { heldGroup, withEdits, type THeldInPage, type TPendingEdit } from '../../rows/row-window';
import { createRow, groupLabel, setRowValues } from '../../rows/rows';
import { useRowOrder, type TRowDrop } from '../../rows/use-row-order';
import { useBreakOut } from '../../use-break-out';
import { useRowQueries } from '../../use-database';
import { useHeld } from '../../use-held';
import { carriedStyle, dropTarget, usePointerDrag, type TDragging } from '../../use-pointer-drag';
import { CardTitle } from '../parts/CardTitle';
import { CardTools } from '../parts/CardTools';
import { NewCard } from '../parts/NewCard';
import { RowName } from '../parts/RowName';
import { RowProperties } from '../parts/RowProperties';

/**
 * Rows as cards in a column per group, like Notion's board: each column has its option's color and count, the
 * first `BOARD_ROWS` cards with "Load more" below, and "New" at its foot. A column draws its first `FIRST_DRAWN`
 * cards and more as the page scrolls near its last one drawn, see `DrawMore`, so a big board shows as fast as the
 * screen holds. Dragging a card to another column sets
 * the grouping property, and within a column it saves the view's `order`, asking first to remove a sort, see
 * `useRowOrder`. Hidden
 * groups sit in a drawer at the end. Each column fetches its own window of the rows, which the index sends in
 * group order.
 */
export const BoardView: React.FC<TBoardViewProps> = (props) => {
	const {
		folder,
		schema,
		view,
		properties,
		columns,
		page,
		revision,
		thisPath,
		views,
		query: base,
		edits,
		held,
		reload,
		onListRows,
		onOpenRow,
		onSetValue,
		onRename,
		onRowMenu
	} = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsViewReadOnly();
	const groupName = view.groupBy?.property ?? '';
	const groupProperty = properties.find((p) => p.name === groupName);
	const [caps, setCaps] = React.useState<ReadonlyMap<string, number>>(() => new Map());
	const [moves, setMoves] = React.useState<TMove[]>([]);
	const [target, setTarget] = React.useState<TCardDrop | null>(null);
	const [adding, setAdding] = React.useState<string | null>(null);
	// How many cards each cell draws of those fetched, by its key, `FIRST_DRAWN` until the page scrolls near its end
	const [drawn, setDrawn] = React.useState<ReadonlyMap<string, number>>(() => new Map());
	// Counts the cards added with a column's New, for the keys of those not written yet
	const newCardsRef = React.useRef(0);

	const groups = React.useMemo(() => boardGroups(page), [page]);
	// The groups the view hides
	const hidden = React.useMemo(
		() => new Set((view.groupBy?.hide ?? []).map(groupKey)),
		[view.groupBy?.hide]
	);
	// A card with several values shows in each of their columns, like Notion's. Compared, as the React compiler can't
	// tell that a call answers a plain value
	const isMulti = isManyValued(groupProperty?.type) === true;
	const openGroups = React.useMemo(
		() => groups.filter((g) => !hidden.has(g.key)),
		[groups, hidden]
	);
	// Notion's sub-groups: rows across the columns, one per sub-group, each holding a cell of every column
	const subName = view.subGroupBy?.property ?? '';
	const subProperty = properties.find((p) => p.name === subName);
	const lanes = React.useMemo(
		() => boardLanes(page, view.subGroupBy?.hide),
		[page, view.subGroupBy?.hide]
	);
	const [foldedLanes, setFoldedLanes] = React.useState<ReadonlySet<string>>(() => new Set());

	// One query per shown column with rows: its window of the rows in group order, then sub-group order
	const queries = React.useMemo(
		() =>
			openGroups
				.filter((g) => g.count > 0)
				.map((g): RowQuery => ({
					...base,
					offset: g.offset,
					limit: Math.min(g.count, caps.get(g.key) ?? BOARD_ROWS)
				})),
		[base, caps, openGroups]
	);
	const fetched = useRowQueries(queries, page, revision);
	// A value changed on a card shows at once, until the columns read after its write arrive
	const shownEdits = React.useMemo(
		() => edits.filter((edit) => edit.until > fetched.revision),
		[edits, fetched.revision]
	);
	// Each column's fetched rows by its key
	const pages = React.useMemo(() => {
		const byKey = new Map<string, RowPage>();
		let i = 0;
		for (const group of openGroups) {
			const fetchedPage = group.count > 0 ? fetched.pages?.[i++] : undefined;
			if (fetchedPage != null) {
				byKey.set(group.key, withEdits(fetchedPage, shownEdits));
			}
		}
		return byKey;
	}, [openGroups, fetched.pages, shownEdits]);
	const counts = React.useMemo(
		() => new Map(openGroups.map((group) => [group.key, group.count])),
		[openGroups]
	);
	// The places cards sit in: a column, or with sub-groups a column's cell in each sub-group's row
	const cells = React.useMemo(() => {
		const byKey = new Map<string, TBoardCell>();
		for (const group of openGroups) {
			for (const lane of lanes ?? [null]) {
				const key = cellKey(lane, group);
				// A column's rows come sub-group after sub-group, as its own counts say
				const count =
					lane == null
						? group.count
						: (group.groups?.find((s) => groupKey(s.value) === lane.key)?.count ?? 0);
				byKey.set(key, { key, group, lane, count });
			}
		}
		return byKey;
	}, [openGroups, lanes]);
	const rowOrder = useRowOrder(view, views, base);
	const { isSorted } = rowOrder;
	const canOrder = !isSorted && rowOrder.canOrder;

	/*
	 * Cards moved or added show where they were dropped or typed until the columns are read after their writes, with
	 * no read in flight: until then a column's window can come from rows read before a write and its count from rows
	 * read after it
	 */
	const isLanding = fetched.isStale || moves.some((m) => m.until > fetched.revision);
	if (!isLanding && moves.length > 0) {
		setMoves([]);
	}
	const shownMoves = isLanding ? moves : NO_MOVES;
	const liveCards = React.useMemo(() => {
		const byKey = new Map<string, Row[]>();
		const order = isSorted ? null : (view.order ?? null);
		for (const group of openGroups) {
			const rows = pages.get(group.key)?.rows ?? [];
			if (lanes == null) {
				byKey.set(group.key, ordered(rows, order));
				continue;
			}
			// The column's rows split by its sub-groups' counts, in the order the index sends them
			let at = 0;
			for (const sub of group.groups ?? []) {
				const key = cellKey({ key: groupKey(sub.value) }, group);
				byKey.set(key, ordered(rows.slice(at, at + sub.count), order));
				at += sub.count;
			}
		}
		const withNew = held == null ? byKey : withHeldCard(byKey, held, isSorted);
		// Cards moved or added but not read back yet show where they were dropped or typed
		return withMoves(withNew, shownMoves, isMulti);
	}, [openGroups, lanes, isMulti, pages, shownMoves, held, isSorted, view.order]);
	// The cards and counts as a drop left them, until the columns read after its write arrive, see `useHeld`: the
	// columns read in between can mix rows from before the write with counts from after it, a card drawn a slot off
	const [answer, setAnswer] = React.useState(fetched.pages);
	if (!isLanding && answer !== fetched.pages) {
		setAnswer(fetched.pages);
	}
	const live = React.useMemo(() => ({ cards: liveCards, counts }), [liveCards, counts]);
	const [landed, holdLanded] = useHeld(live, answer);
	const { cards } = landed;
	// Column by column, as the cards read
	React.useEffect(() => {
		onListRows([...cells.keys()].flatMap((key) => cards.get(key) ?? []));
		return () => onListRows(null);
	}, [cells, cards, onListRows]);

	// MARK: - Moving cards

	const isMovable = isMovableGroup(groupProperty);
	const drag = usePointerDrag<{ row: Row; from: string }>({
		onMove: (_item, x, y) => setTarget(dropAt(x, y)),
		onDrop: (item, x, y) => {
			setTarget(null);
			const at = dropAt(x, y);
			if (at != null) {
				void move(item.row, item.from, at.key, at.index);
			}
		},
		onCancel: () => setTarget(null)
	});

	/*
	 * A card dropped in another column takes its group's value, and in another sub-group's row that one's too; within
	 * its own cell it takes its place in the view's order
	 */
	const move = async (row: Row, from: string, to: string, index: number): Promise<void> => {
		const fromCell = cells.get(from);
		const toCell = cells.get(to);
		if (fromCell == null || toCell == null) {
			return;
		}
		const isOtherColumn = fromCell.group.key !== toCell.group.key;
		const isOtherLane = fromCell.lane?.key !== toCell.lane?.key;
		const canMove = (!isOtherColumn || isMovable) && (!isOtherLane || isMovableGroup(subProperty));
		if (!canMove || (from === to && !rowOrder.canOrder)) {
			return;
		}
		const cell = (cards.get(to) ?? []).filter((r) => r.path !== row.path);
		const nameAt = (at: number): string | null => {
			const card = cell[at];
			return card == null ? null : baseName(card.path);
		};
		const drop: TRowDrop = {
			moved: [baseName(row.path)],
			group: toCell.group.value,
			sub: toCell.lane?.value ?? null,
			after: nameAt(index - 1),
			before: nameAt(index)
		};
		const changes: [string, unknown][] = [];
		if (isOtherColumn && groupProperty != null) {
			const value = row.properties[groupName];
			changes.push([
				groupName,
				movedValue(
					groupProperty,
					value,
					fromCell.group.value,
					toCell.group.value,
					toCell.group.title
				)
			]);
		}
		if (isOtherLane && subProperty != null) {
			const value = row.properties[subName];
			changes.push([
				subName,
				movedValue(
					subProperty,
					value,
					fromCell.lane?.value ?? null,
					toCell.lane?.value ?? null,
					toCell.lane?.title
				)
			]);
		}
		const moved: TMove = {
			row: { ...row, properties: { ...row.properties, ...Object.fromEntries(changes) } },
			from,
			to,
			index,
			until: Number.POSITIVE_INFINITY
		};
		// The card's values and its cell's order, which the view saves a moment later, undo as one
		if (changes.length > 0) {
			workspace.history.joinNext();
		}
		const land = (): void => {
			setMoves((list) => [...list.filter((m) => m.row.path !== row.path), moved]);
			holdLanded({ cards: withMoves(cards, [moved], isMulti), counts: landed.counts });
		};
		// Within a sorted cell the card lands once Rust finds it ties with the cards around it, else it asks to remove
		// the sort first, and the card stays until it does
		if (from === to && isSorted) {
			await rowOrder.place(drop, land);
		} else {
			land();
			if (canOrder) {
				await rowOrder.place(drop);
			}
		}
		if (changes.length > 0) {
			const names = changes.map(([name]) => name).join(' and ');
			await tryOrTell(`Couldn't change ${names}`, () =>
				setRowValues(workspace, schema, row, Object.fromEntries(changes))
			);
		}
		const until = reload();
		setMoves((list) => list.map((m) => (m === moved ? { ...m, until } : m)));
	};

	// MARK: - Groups and new cards

	const setHidden = (key: string, isHidden: boolean): void => {
		if (views == null || view.groupBy == null) {
			return;
		}
		const values = groups.filter((g) => (g.key === key ? isHidden : hidden.has(g.key)));
		const groupBy = { ...view.groupBy, hide: values.map((g) => g.value) };
		views.updateView((v) => ({ ...v, groupBy }));
	};

	/*
	 * A card added with a column's New shows at once at the column's end, where it was typed, before its file is
	 * written: as soon as its values are known
	 */
	const create = async (cell: TBoardCell, title: TTypedTitle): Promise<void> => {
		const { group, lane } = cell;
		const shown: { move: TMove | null } = { move: null };
		const show = (values: Record<string, unknown>): void => {
			const path = `${NEW_CARD}${++newCardsRef.current}`;
			workspace.showTitle(path, title);
			const move: TMove = {
				row: { path, title: title.text ?? '', properties: values },
				from: NEW_CARD,
				to: cell.key,
				index: cards.get(cell.key)?.length ?? 0,
				until: Number.POSITIVE_INFINITY
			};
			shown.move = move;
			setMoves((list) => [...list, move]);
		};
		const place = {
			view,
			group: { property: groupName, value: group.value },
			subGroup: lane == null ? null : { property: subName, value: lane.value },
			thisPath
		};
		const path = await createRow(workspace, folder, schema, title, place, { onValues: show }).catch(
			(error: unknown) => {
				tellError("Couldn't add the page", error);
				return null;
			}
		);
		const until = reload();
		setMoves((list) =>
			list.flatMap((m) =>
				m !== shown.move ? [m] : path == null ? [] : [{ ...m, row: { ...m.row, path }, until }]
			)
		);
	};

	// MARK: - UI

	// A board runs to the page's right edge, in a page and on its database's own page alike, as Notion's does. Columns
	// past its edge scroll sideways under a scroll bar that stays, like Notion's, and are cut there without a fade, as a
	// table's are, Notion's and a native scroll view's: a fade over a column's tinted box reads as a box drawn wrong
	// rather than as more to scroll to.
	const boardRef = React.useRef<HTMLDivElement>(null);
	const breakOut = useBreakOut(boardRef, true);
	const shown = columns.filter((p) => p !== groupProperty && p !== subProperty);
	const hiddenGroups = groups.filter((g) => hidden.has(g.key));
	const carried = drag.dragging;
	const isColored = view.groupBy?.colors !== false;
	const colorOf = (group: TBoardGroup): OptionColor =>
		groupProperty != null && typeof group.value === 'string' && hasOptions(groupProperty)
			? optionColor(groupProperty, group.value)
			: 'default';
	// The column a move's cell is in, for the counts of cards moved or added but not read back yet
	const columnOf = (key: string): string | undefined => cells.get(key)?.group.key;
	const isMoved = (m: TMove): boolean => m.from !== m.to && columnOf(m.from) !== columnOf(m.to);

	const columnHeader = (group: TBoardGroup): React.ReactNode => {
		const total = landed.counts.get(group.key) ?? group.count;
		const count =
			total +
			shownMoves.filter((m) => isMoved(m) && columnOf(m.to) === group.key).length -
			shownMoves.filter((m) => isMoved(m) && columnOf(m.from) === group.key).length;
		// With sub-groups, + adds in the first sub-group's row
		const first = cellKey(lanes?.[0] ?? null, group);
		return (
			<header className="flex h-(--property-row-h) items-center gap-1.5 pr-0.5 pl-1">
				{page.groups == null ? (
					<span className="text-muted text-sm">All</span>
				) : (
					<GroupLabel group={group} property={groupProperty} name={groupName} />
				)}
				<span className="text-subtle text-xs tabular-nums">{count}</span>
				<span className="flex-1" />
				{/* Notion's ⋯ and + side by side, the content's own controls */}
				<span className="flex">
					{views != null && page.groups != null ? (
						<ColumnMenu
							folder={folder}
							property={groupProperty}
							group={group}
							onHide={() => setHidden(group.key, true)}
						/>
					) : null}
					{isReadOnly ? null : (
						<IconButton
							label={`New page in ${columnLabel(group, groupName)}`}
							className="opacity-0 transition-opacity group-hover/column:opacity-100 focus-visible:opacity-100"
							onClick={() => setAdding(first)}
						>
							<PlusIcon />
						</IconButton>
					)}
				</span>
			</header>
		);
	};

	// A cell's cards, "Load more" while its column holds more than it fetched, and New at its foot
	const cellBody = (cell: TBoardCell): React.ReactNode => {
		const { group, lane } = cell;
		const fetchedRows = cards.get(cell.key) ?? [];
		// A cell being added to draws all it holds, so the card typed or held at its end shows
		const isAddedTo = adding === cell.key || fetchedRows.some((r) => held?.isAt(r.path) === true);
		const limit = isAddedTo ? fetchedRows.length : (drawn.get(cell.key) ?? FIRST_DRAWN);
		const rows = fetchedRows.slice(0, limit);
		const isUndrawn = fetchedRows.length > limit;
		const total = landed.counts.get(group.key) ?? group.count;
		const loaded = Math.min(total, caps.get(group.key) ?? BOARD_ROWS);
		const isCut = !isUndrawn && total > loaded && (lane == null || fetchedRows.length < cell.count);
		const color = colorOf(group);
		const label =
			lane == null
				? columnLabel(group, groupName)
				: `${columnLabel(group, groupName)}, ${laneLabel(lane, subName)}`;
		return (
			<>
				<div role="list" aria-label="Pages" className="flex flex-col gap-1.5">
					{rows.map((row, i) => (
						<React.Fragment key={row.path}>
							{target?.key === cell.key && target.index === i ? (
								<DropSlot height={carried?.height} />
							) : null}
							<BoardCard
								folder={folder}
								row={row}
								columns={shown}
								isCarried={carried?.item.row.path === row.path}
								// Its place goes to the slot while the pointer is over a column, so no column holds it twice
								isHidden={carried?.item.row.path === row.path && target != null}
								onPointerDown={(e) => isReadOnly || drag.start({ row, from: cell.key }, e)}
								onOpen={(e) => {
									if (!drag.wasDropped()) {
										onOpenRow(row.path, e);
									}
								}}
								onSetValue={onSetValue}
								onRename={onRename}
								onMenu={(x, y, owner) => onRowMenu([row.path], x, y, owner)}
							/>
						</React.Fragment>
					))}
					{target?.key === cell.key && target.index >= rows.length ? (
						<DropSlot height={carried?.height} />
					) : null}
				</div>
				{isUndrawn ? (
					<DrawMore
						// Watched anew for each step, so a sentinel still near after one draws the next
						key={limit}
						onNear={() => setDrawn((current) => new Map(current).set(cell.key, limit + DRAW_STEP))}
					/>
				) : null}
				{isCut ? (
					<Button
						variant="ghost"
						className="text-muted justify-start"
						onClick={() =>
							setCaps((current) => new Map(current).set(group.key, loaded + BOARD_ROWS))
						}
					>
						{lane == null ? `Load ${Math.min(BOARD_ROWS, total - loaded)} more` : 'Load more'}
					</Button>
				) : null}
				{isReadOnly ? null : adding === cell.key ? (
					<NewCard
						folder={folder}
						onCreate={(title) => void create(cell, title)}
						onDone={() => setAdding(null)}
					/>
				) : (
					<Button
						variant="ghost"
						aria-label={lane == null ? undefined : `New page in ${label}`}
						className={cn(
							'text-subtle justify-start',
							// In the column's color, as Notion's New page is
							isColored &&
								color !== 'default' &&
								'text-[color:color-mix(in_oklab,var(--option-dot)_50%,var(--option-fg))]'
						)}
						onClick={() => setAdding(cell.key)}
					>
						<PlusIcon />
						New page
					</Button>
				)}
			</>
		);
	};

	// A column's box, or with sub-groups its cell in a sub-group's row, tinted with its option's color. Light cards are
	// white on it; in dark it keeps near the page and its cards are lighter in the same tint, as Notion's, where cards
	// darker than it read as holes.
	const boxClass = cn(
		'group/column flex w-65 shrink-0 flex-col gap-1.5 rounded-(--radius-card) p-1.5',
		// Notion's Color columns, on unless the view turns it off
		isColored && [
			'bg-[color:color-mix(in_oklab,var(--option-bg)_38%,transparent)]',
			'dark:bg-[color:color-mix(in_oklab,var(--option-bg)_15%,transparent)]',
			'dark:[--card-fill:color-mix(in_oklab,var(--option-bg)_19%,transparent)]'
		]
	);

	const hiddenDrawer =
		hiddenGroups.length > 0 ? (
			<section aria-label="Hidden groups" className="flex w-56 shrink-0 flex-col gap-0.5 p-1.5">
				<h3 className="text-subtle flex h-(--property-row-h) items-center px-1 text-sm">
					Hidden groups
				</h3>
				{hiddenGroups.map((group) => (
					<ContentRow key={group.key} className="group/hidden gap-1.5 px-1">
						<GroupLabel group={group} property={groupProperty} name={groupName} />
						<span className="text-subtle text-xs tabular-nums">{group.count}</span>
						<span className="flex-1" />
						<IconButton
							label={`Show ${columnLabel(group, groupName)}`}
							// size: an action in a hidden group's row
							size="small"
							className="opacity-0 transition-opacity group-hover/hidden:opacity-100 focus-visible:opacity-100"
							onClick={() => setHidden(group.key, false)}
						>
							<EyeIcon />
						</IconButton>
					</ContentRow>
				))}
			</section>
		) : null;

	return (
		<div
			ref={boardRef}
			role="list"
			aria-label="Board"
			style={breakOut}
			className={cn(
				'scrollbar-x flex overflow-x-auto overflow-y-hidden py-3 transition-opacity',
				lanes == null ? 'items-start gap-3' : 'flex-col gap-1',
				fetched.isStale && 'opacity-70'
			)}
		>
			{fetched.error != null ? (
				<p role="alert" className="text-muted text-sm">
					Couldn't show these pages: {fetched.error}
				</p>
			) : null}
			{lanes == null ? (
				<>
					{openGroups.map((group) => (
						<section
							key={group.key}
							role="listitem"
							aria-label={columnLabel(group, groupName)}
							data-board-column={group.key}
							style={optionStyle(colorOf(group))}
							className={boxClass}
						>
							{columnHeader(group)}
							{cellBody(cells.get(group.key) ?? { key: group.key, group, lane: null, count: 0 })}
						</section>
					))}
					{hiddenDrawer}
				</>
			) : (
				<>
					{/* The columns' headers once, over the sub-groups' rows, as Notion's sub-grouped board has them */}
					<div className="flex w-max items-start gap-3">
						{openGroups.map((group) => (
							<div
								key={group.key}
								role="listitem"
								aria-label={columnLabel(group, groupName)}
								style={optionStyle(colorOf(group))}
								className={boxClass}
							>
								{columnHeader(group)}
							</div>
						))}
						{hiddenDrawer}
					</div>
					{lanes.map((lane) => {
						const isFolded = foldedLanes.has(lane.key);
						return (
							<div
								key={lane.key}
								role="group"
								aria-label={laneLabel(lane, subName)}
								className="flex w-max flex-col gap-1"
							>
								<GroupHeader
									group={lane}
									property={subProperty}
									name={subName}
									isCollapsed={isFolded}
									onToggle={() =>
										setFoldedLanes((current) => {
											const next = new Set(current);
											if (!next.delete(lane.key)) {
												next.add(lane.key);
											}
											return next;
										})
									}
									className="sticky left-0 mt-2 self-start"
								/>
								{isFolded ? null : (
									<div className="flex items-start gap-3">
										{openGroups.map((group) => {
											const key = cellKey(lane, group);
											const cell = cells.get(key) ?? { key, group, lane, count: 0 };
											return (
												<section
													key={key}
													aria-label={`${columnLabel(group, groupName)}, ${laneLabel(lane, subName)}`}
													data-board-column={key}
													style={optionStyle(colorOf(group))}
													className={boxClass}
												>
													{cellBody(cell)}
												</section>
											);
										})}
									</div>
								)}
							</div>
						);
					})}
				</>
			)}
			{rowOrder.dialog}
			{carried != null ? (
				<div style={carriedIn(carried, target)}>
					<BoardCard folder={folder} row={carried.item.row} columns={shown} isLifted />
				</div>
			) : null}
		</div>
	);
};

interface TBoardViewProps {
	folder: string;
	schema: TDatabaseSchema;
	/** The view as its layout shows it, as Rust works it out */
	view: TView;
	/** Its rows' query as Rust works it out, which each column sets its window on */
	query: RowQuery;
	properties: TProperty[];
	/** The properties each card shows */
	columns: TProperty[];
	/** The view's counting query: groups and their counts, no rows */
	page: RowPage;
	revision: number;
	thisPath: string | null;
	/** The views, for hiding groups and saving a dragged order; `null` where the view can't be changed */
	views: TViews | null;
	/** The row just added, which the board holds last in its column, see `TLayoutProps.held` */
	held: THeldInPage | null;
	/** Values changed on cards but not read back yet, which show over the fetched cards, see `TLayoutProps.edits` */
	edits: readonly TPendingEdit[];
	reload: () => number;
	/** Says which cards it shows, see `TLayoutProps.onListRows` */
	onListRows: (rows: readonly Row[] | null) => void;
	onOpenRow: (path: string, press?: TOpenPress) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	onRename: (row: Row, title: TTypedTitle) => void;
	/** Opens the row menu of the rows at `paths` at the point `x`, `y`, as the table's ⋮⋮ does, `owner` its trigger */
	onRowMenu: (paths: string[], x: number, y: number, owner: Element) => void;
}

// The key of the column of rows without a value

// Cards a column shows before "Load more", like Notion's load limit
const BOARD_ROWS = 50;
// Cards a cell draws at first, more than a tall window shows, and how many more each time the page nears its end
const FIRST_DRAWN = 15;
const DRAW_STEP = 25;

const NO_MOVES: TMove[] = [];

// Where a card added with a column's New comes from, and how the key of one not written yet starts
const NEW_CARD = '\u0000new:';

interface TMove {
	/** The row with its new value */
	row: Row;
	from: string;
	to: string;
	index: number;
	/** The revision from which the rows hold the move, infinite while it is written */
	until: number;
}

interface TBoardGroup extends RowGroup {
	key: string;
	/** Where the group's rows start among all matching rows */
	offset: number;
}

/**
 * The board's columns: the index's groups with where each one's rows start, and the column without a value last,
 * as Notion's "No Status" is, so the first column holds work. Without grouping, one column holds every row.
 */
function boardGroups(page: RowPage): TBoardGroup[] {
	if (page.groups == null) {
		return [{ value: null, title: null, count: page.matching, key: 'all', offset: 0 }];
	}
	let offset = 0;
	const groups = page.groups.map((g) => {
		const group = { ...g, key: groupKey(g.value), offset };
		offset += g.count;
		return group;
	});
	// Rows without a value last, as Notion's "No Status", also while it is empty unless the view hides empty groups
	const empty = groups.find((g) => g.value == null);
	const rest = groups.filter((g) => g !== empty);
	return empty != null ? [...rest, empty] : rest;
}

function hasOptions(property: TProperty): boolean {
	return (
		property.type === 'select' || property.type === 'status' || property.type === 'multi_select'
	);
}

/** A column's name for its buttons and their labels: a relation's page by its title, as its header shows it */
function columnLabel(group: TBoardGroup, name: string): string {
	return group.key === 'all' ? 'All' : (group.title ?? groupLabel(group.value, name));
}

/** A sub-group's row across the board's columns, Notion's sub-group of a board */
interface TBoardLane extends RowGroup {
	key: string;
}

/** Where cards sit: a column, or with sub-groups a column's cell in a sub-group's row, with the count of its rows */
interface TBoardCell {
	key: string;
	group: TBoardGroup;
	lane: TBoardLane | null;
	count: number;
}

/** A cell's key: its column's, with sub-groups after its sub-group's */
function cellKey(lane: Pick<TBoardLane, 'key'> | null, group: Pick<TBoardGroup, 'key'>): string {
	return lane == null ? group.key : `${lane.key}\u0001${group.key}`;
}

/** The board's sub-groups, the rows of its columns, `null` when it has none; those the view hides are left out */
function boardLanes(
	page: RowPage,
	hidden: readonly unknown[] | null | undefined
): TBoardLane[] | null {
	if (page.subGroups == null) {
		return null;
	}
	const hiddenKeys = new Set((hidden ?? []).map(groupKey));
	return page.subGroups
		.map((g) => ({ ...g, key: groupKey(g.value) }))
		.filter((g) => !hiddenKeys.has(g.key));
}

/** A sub-group's name for its row's label: a relation's page by its title, as its header shows it */
function laneLabel(lane: TBoardLane, name: string): string {
	return lane.title ?? groupLabel(lane.value, name);
}

/** `cards` with `moves` laid over them: each moved or added card out of the cells it left and in its new place */
function withMoves(
	cards: ReadonlyMap<string, Row[]>,
	moves: readonly TMove[],
	isMulti: boolean
): Map<string, Row[]> {
	const byKey = new Map(cards);
	for (const move of moves) {
		// A card being added shows once, also when the rows read since its file was written hold it
		const isUnwritten = move.row.path.startsWith(NEW_CARD);
		const isShown = (row: Row, key: string): boolean =>
			row.path !== move.row.path &&
			!(isUnwritten && key === move.to && row.title === move.row.title);
		for (const [key, rows] of byKey) {
			// A card with several values stays in its other columns
			if (!isMulti || key === move.from || key === move.to) {
				byKey.set(
					key,
					rows.filter((r) => isShown(r, key))
				);
			}
		}
		const into = byKey.get(move.to);
		if (into != null) {
			into.splice(Math.min(move.index, into.length), 0, move.row);
		}
	}
	return byKey;
}

/**
 * `cards` with the row the view holds, see `HeldRowCx`, last in its cell while it's sorted, also where the view's
 * filters leave it out; in an unsorted cell a row just added is last by itself
 */
function withHeldCard(
	cards: ReadonlyMap<string, Row[]>,
	held: THeldInPage,
	isSorted: boolean
): Map<string, Row[]> {
	const byKey = new Map(cards);
	const isHeld = (row: Row): boolean => held.isAt(row.path);
	const own = [...cards].filter(([, rows]) => rows.some(isHeld)).map(([key]) => key);
	if (own.length > 0 && !isSorted) {
		return byKey;
	}
	const { value, sub } = heldGroup(held);
	const lane = held.subGroupBy == null ? null : { key: groupKey(sub) };
	const column = held.groupBy == null ? 'all' : groupKey(value);
	// A card with several values in each of their columns
	for (const key of own.length > 0 ? own : [cellKey(lane, { key: column })]) {
		const rows = byKey.get(key);
		if (rows != null) {
			byKey.set(key, [...rows.filter((row) => !isHeld(row)), rows.find(isHeld) ?? held.row]);
		}
	}
	return byKey;
}

/** Rows in a dragged order, as the index orders them, so a drop shows before the rows are read again */
function ordered(rows: Row[], order: readonly string[] | null): Row[] {
	if (order == null || order.length === 0) {
		return rows;
	}
	const place = new Map(order.map((name, i) => [name, i]));
	return rows
		.map((row, i) => ({ row, i }))
		.sort(
			(a, b) =>
				(place.get(baseName(a.row.path)) ?? Number.MAX_SAFE_INTEGER) -
					(place.get(baseName(b.row.path)) ?? Number.MAX_SAFE_INTEGER) || a.i - b.i
		)
		.map(({ row }) => row);
}

/** Where a carried card lands, and where in the window the room it opens there starts */
interface TCardDrop {
	key: string;
	index: number;
	top: number;
}

/**
 * The column and place under the pointer: before the first card whose middle is below it. The cards are measured where
 * they sit without the room the place opens, so the place doesn't jump as the room opens under the pointer.
 */
function dropAt(x: number, y: number): TCardDrop | null {
	const column = dropTarget(x, y, 'data-board-column');
	const key = column?.dataset['boardColumn'];
	const list = column?.querySelector<HTMLElement>('[role="list"]');
	if (column == null || key == null || list == null) {
		return null;
	}
	const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
	const slot = list.querySelector<HTMLElement>('[data-drop-slot]');
	const room = slot == null ? 0 : slot.getBoundingClientRect().height + gap;
	const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-board-card]'))
		.filter((card) => card.dataset['carried'] == null)
		.map((card) => {
			const rect = card.getBoundingClientRect();
			const shift =
				slot != null &&
				(slot.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
					? room
					: 0;
			return { middle: rect.top + rect.height / 2 - shift, bottom: rect.bottom - shift };
		});
	const found = cards.findIndex((card) => y < card.middle);
	const index = found < 0 ? cards.length : found;
	const above = cards[index - 1];
	const top = above == null ? list.getBoundingClientRect().top : above.bottom + gap;
	return { key, index, top };
}

/**
 * The carried card's copy: at the pointer, and over a column in the room its place opens, so it shows where it lands
 * and the drop line above the room never crosses its text, however it was grabbed
 */
function carriedIn(carried: TDragging<unknown>, target: TCardDrop | null): React.CSSProperties {
	const style = carriedStyle(carried);
	return target == null ? style : { ...style, top: target.top };
}

/**
 * Notion's ⋯ on a column's header: Hide group, and for an option's column its name, which renames it in every row,
 * and its color, from the option menu Edit property has. A status's column also sets the option's group.
 */
const ColumnMenu: React.FC<{
	folder: string;
	property: TProperty | undefined;
	group: TBoardGroup;
	onHide: () => void;
}> = (props) => {
	const { folder, property, group, onHide } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(false);
	const option = typeof group.value === 'string' ? group.value : null;
	const trigger = (
		<IconButton
			label="Group actions"
			className="opacity-0 transition-opacity group-hover/column:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
		>
			<EllipsisIcon />
		</IconButton>
	);
	const hide = (
		<PopoverItem
			onClick={() => {
				setIsOpen(false);
				onHide();
			}}
		>
			<EyeOffIcon />
			Hide group
		</PopoverItem>
	);
	if (
		property != null &&
		option != null &&
		hasOptions(property) &&
		optionsOf(property).some((o) => o.name === option)
	) {
		return (
			<OptionPopover
				place="below"
				trigger={trigger}
				isOpen={isOpen}
				onOpenChange={setIsOpen}
				folder={folder}
				property={property}
				option={option}
				{...tellingEdit(workspace, folder, property.name)}
				onRenamed={() => setIsOpen(false)}
				asColumn={hide}
			/>
		);
	}
	return (
		<Popover open={isOpen} opener="trigger" onOpenChange={setIsOpen}>
			<PopoverTrigger render={trigger} />
			<PopoverContent align="start" className="flex w-(--w-menu-sm) flex-col p-(--menu-inset)">
				{hide}
			</PopoverContent>
		</Popover>
	);
};

/**
 * Draws more of a cell's fetched cards once the page's scroll area, or the window, comes within a screen of the cell's
 * last card drawn. A column scrolled out of the board's sides is clipped, so it draws more only once it shows, and a
 * board in a tab kept hidden draws none.
 */
const DrawMore: React.FC<{ onNear: () => void }> = (props) => {
	const { onNear } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	useWhileShown(() => {
		const element = ref.current;
		if (element == null) {
			return undefined;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					observer.disconnect();
					onNear();
				}
			},
			{ root: element.closest('[data-page-scroll]'), rootMargin: '100% 0px' }
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [onNear]);
	return <div ref={ref} aria-hidden className="h-px shrink-0" />;
};

/**
 * Where a carried card lands: Notion's gap of its height opening in the column under the pointer, so the column grows
 * to hold it and the card never hangs past its foot, with the drop line a table's row and a page's block land on in
 * the gap between cards above it, so every drag in Kioku says where it lands one way
 */
const DropSlot: React.FC<{ height: number | undefined }> = (props) => (
	<div aria-hidden data-drop-slot="" style={{ height: props.height }} className="relative shrink-0">
		<div
			data-drop-line=""
			className={cn(DROP_LINE, 'absolute inset-x-0 -top-0.75 -translate-y-1/2')}
		/>
	</div>
);

const BoardCard: React.FC<TBoardCardProps> = (props) => {
	const {
		folder,
		row,
		columns,
		isCarried = false,
		isHidden = false,
		isLifted = false,
		onPointerDown,
		onOpen,
		onSetValue,
		onRename,
		onMenu
	} = props;
	const workspace = useWorkspace();
	// A card not written yet has no file to name it; an untitled one reads "New page", as rows do
	const title = useShownTitle(
		row.path,
		row.path.startsWith(NEW_CARD) ? pageName(row.title) : workspace.tree.pageTitle(row.path)
	);
	// The card open in the peek is tinted, as the table tints its row
	const isPeeked = useCompute(workspace.$peek, (peek) => !isLifted && peek?.path === row.path, [
		row.path,
		isLifted
	]);
	// Notion's pencil on hover turns the title into a field, so a card is renamed without opening it
	const [isRenaming, setIsRenaming] = React.useState(false);
	const canRename = onRename != null && !isLifted && !row.path.startsWith(NEW_CARD);
	const pick = useCardPick(row.path);
	const isSelected = pick.isSelected && !isLifted;
	return (
		<div
			// Not a button: url properties inside have their own open button
			role="link"
			tabIndex={isLifted ? -1 : 0}
			aria-label={title}
			data-board-card=""
			data-row-path={row.path.startsWith(NEW_CARD) || isLifted ? undefined : row.path}
			data-peeked={isPeeked ? '' : undefined}
			data-carried={isCarried ? '' : undefined}
			onPointerDown={isRenaming ? undefined : onPointerDown}
			data-selected={isSelected ? '' : undefined}
			onClick={(e) => {
				if (!isRenaming && !pick.onPick(e)) {
					onOpen?.(e);
				}
			}}
			onAuxClick={(e) => {
				if (!isRenaming && e.button === 1) {
					onOpen?.(e);
				}
			}}
			onKeyDown={(e) => {
				if (e.key === 'Enter' && !isRenaming) {
					onOpen?.();
				}
			}}
			className={cn(
				'group/card shadow-card relative flex cursor-default flex-col items-start gap-2.5 rounded-(--radius-card) border-[0.5px] border-(--card-edge) bg-(--card-fill,var(--base-100)) px-2.5 py-2 text-left transition-[background-color,opacity] duration-100 select-none hover:bg-[color:color-mix(in_srgb,var(--fill-ink)_4.7%,var(--card-fill,var(--base-100)))]',
				isCarried && 'opacity-40',
				isHidden && 'hidden',
				isLifted && ['shadow-(--sh-overlay)', CARRIED],
				isPeeked && PEEKED,
				isSelected && SELECTED_CARD
			)}
		>
			<CardTitle
				row={row}
				lines={3}
				isRenaming={isRenaming}
				onRename={onRename}
				onRenamed={() => setIsRenaming(false)}
			>
				{row.path.startsWith(NEW_CARD) ? title : <RowName path={row.path} />}
			</CardTitle>
			<RowProperties
				folder={folder}
				row={row}
				columns={columns}
				isStacked
				// A card not written yet has no file to change, and the carried copy is only a picture
				onSetValue={isLifted || row.path.startsWith(NEW_CARD) ? undefined : onSetValue}
			/>
			{canRename && !isRenaming ? (
				<CardTools place="corner" onRename={() => setIsRenaming(true)} onMenu={onMenu} />
			) : null}
		</div>
	);
};

// The card open in the peek, tinted like the table's row
const PEEKED =
	'bg-[color:color-mix(in_oklab,var(--primary)_7%,var(--card-fill,var(--base-100)))] hover:bg-[color:color-mix(in_oklab,var(--primary)_10%,var(--card-fill,var(--base-100)))]';

interface TBoardCardProps {
	folder: string;
	row: Row;
	columns: TProperty[];
	/** The card's place while its copy is carried */
	isCarried?: boolean;
	/** Left out while its slot shows where it goes */
	isHidden?: boolean;
	/** The copy under the pointer */
	isLifted?: boolean;
	onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
	onOpen?: (event?: React.MouseEvent) => void;
	onSetValue?: (row: Row, name: string, value: unknown) => void;
	/** Renames the card's page, from Notion's pencil on hover */
	onRename?: (row: Row, title: TTypedTitle) => void;
	/** Opens the row's menu at a point, from Notion's ⋯ on hover, `owner` the ⋯ whose second press closes it */
	onMenu?: (x: number, y: number, owner: Element) => void;
}
