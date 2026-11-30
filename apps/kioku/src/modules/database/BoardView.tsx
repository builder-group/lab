import { useCompute } from 'feature-react/state';
import React from 'react';
import {
	Button,
	EyeIcon,
	EyeOffIcon,
	IconButton,
	PlusIcon,
	tellError,
	tryOrTell
} from '@/components';
import type { Row, RowGroup, RowPage, RowQuery } from '@/environment';
import { cn, useScrollEdges } from '@/lib';
import {
	baseName,
	IconGlyph,
	pageTitle,
	usePageIcon,
	useShownTitle,
	useWorkspace
} from '../workspace';
import {
	newRowProperties,
	toRowQuery,
	type TDatabaseSchema,
	type TProperty,
	type TView
} from './database';
import { readList } from './format';
import { groupKey, GroupLabel } from './GroupHeader';
import { RowProperties } from './ListView';
import { optionColor, optionStyle } from './option-colors';
import type { TViews } from './PropertyMenu';
import { createRow, setRowValue } from './rows';
import { useRowQueries } from './use-database';
import { carriedStyle, dropTarget, usePointerDrag } from './use-pointer-drag';

/**
 * Rows as cards in a column per group, like Notion's board: each column has its option's colour and count, the
 * first `BOARD_ROWS` cards with "Load more" below, and "New" at its foot. Dragging a card to another column sets
 * the grouping property, and within a column, while the view has no sort, it saves the view's `order`. Hidden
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
		reload,
		onOpenRow,
		search
	} = props;
	const workspace = useWorkspace();
	const groupName = view.groupBy?.property ?? '';
	const groupProperty = properties.find((p) => p.name === groupName);
	const [caps, setCaps] = React.useState<ReadonlyMap<string, number>>(() => new Map());
	const [moves, setMoves] = React.useState<TMove[]>([]);
	const [target, setTarget] = React.useState<{ key: string; index: number } | null>(null);
	const [adding, setAdding] = React.useState<string | null>(null);
	// Counts the cards added with a column's New, for the keys of those not written yet
	const newCardsRef = React.useRef(0);

	const groups = React.useMemo(() => boardGroups(page, groupProperty), [page, groupProperty]);
	// The groups the view hides, and the column of rows without a value while it is empty, unless the view keeps it
	const hiddenByView = React.useMemo(
		() => new Set((view.groupBy?.hidden ?? []).map(groupKey)),
		[view.groupBy?.hidden]
	);
	const isNoValueLeftOut =
		view.groupBy?.showNoValue !== true && groups.some((g) => g.key === NO_VALUE && g.count === 0);
	const hidden = React.useMemo(
		() => (isNoValueLeftOut ? new Set([...hiddenByView, NO_VALUE]) : hiddenByView),
		[hiddenByView, isNoValueLeftOut]
	);
	// A card with several options shows in each of their columns, like Notion's, so each column asks for the rows
	// that have its option rather than taking its window of the rows in group order
	const isMulti = groupProperty?.type === 'multi_select' && page.groups != null;
	const openGroups = React.useMemo(
		() => groups.filter((g) => !hidden.has(g.key)),
		[groups, hidden]
	);

	// One query per shown column with rows: its window of the rows in group order
	const base = React.useMemo(
		() => toRowQuery(folder, { ...schema, properties }, view, 0, thisPath, search),
		[folder, schema, properties, view, thisPath, search]
	);
	const queries = React.useMemo(
		() =>
			isMulti
				? openGroups.map((g): RowQuery => ({
						...base,
						filters: [
							...(base.filters ?? []),
							g.value == null
								? { property: groupName, op: 'is_empty', value: null }
								: { property: groupName, op: 'contains', value: g.value }
						],
						groupBy: null,
						offset: 0,
						limit: caps.get(g.key) ?? BOARD_ROWS
					}))
				: openGroups
						.filter((g) => g.count > 0)
						.map((g): RowQuery => ({
							...base,
							offset: g.offset,
							limit: Math.min(g.count, caps.get(g.key) ?? BOARD_ROWS)
						})),
		[base, caps, openGroups, isMulti, groupName]
	);
	const fetched = useRowQueries(queries, page, revision);
	// Each column's count: its option's rows for a multi-select, else the index's group count
	const counts = React.useMemo(() => {
		const byKey = new Map<string, number>();
		openGroups.forEach((g, i) =>
			byKey.set(g.key, isMulti ? (fetched.pages?.[i]?.matching ?? g.count) : g.count)
		);
		return byKey;
	}, [openGroups, isMulti, fetched.pages]);
	const shownGroups = React.useMemo(
		() =>
			// Hide empty groups goes by the columns' own counts, since a card can sit in several
			isMulti && view.groupBy?.hideEmpty === true && fetched.pages != null
				? openGroups.filter((g) => (counts.get(g.key) ?? 0) > 0)
				: openGroups,
		[openGroups, isMulti, view.groupBy?.hideEmpty, fetched.pages, counts]
	);
	const isSorted = view.sorts.length > 0;
	const canOrder = !isSorted && views != null;

	const shownMoves = moves.filter((m) => m.until > fetched.revision);
	const cards = React.useMemo(() => {
		const byKey = new Map<string, Row[]>();
		let i = 0;
		for (const group of openGroups) {
			const rows = isMulti || group.count > 0 ? (fetched.pages?.[i++]?.rows ?? []) : [];
			byKey.set(group.key, ordered(rows, isSorted ? null : (view.order ?? null)));
		}
		// Cards moved or added but not read back yet show where they were dropped or typed
		for (const move of shownMoves) {
			// A card being added shows once, also when the rows read since its file was written hold it
			const isUnwritten = move.row.path.startsWith(NEW_CARD);
			const isShown = (row: Row, key: string): boolean =>
				row.path !== move.row.path &&
				!(isUnwritten && key === move.to && row.title === move.row.title);
			for (const [key, rows] of byKey) {
				// A multi-select card stays in its other options' columns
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
	}, [openGroups, isMulti, fetched.pages, shownMoves, isSorted, view.order]);

	// MARK: - Moving cards

	const isMovable = groupProperty != null && MOVABLE.has(groupProperty.type);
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

	const move = async (row: Row, from: string, to: string, index: number): Promise<void> => {
		const toGroup = groups.find((g) => g.key === to);
		if (toGroup == null || (from !== to && !isMovable) || (from === to && !canOrder)) {
			return;
		}
		// The card's value and its column's order, which the view saves a moment later, undo as one
		workspace.history.joinNext();
		const column = (cards.get(to) ?? []).filter((r) => r.path !== row.path);
		const titles = column.map((r) => r.title);
		titles.splice(Math.min(index, titles.length), 0, row.title);
		const value =
			from === to || groupProperty == null
				? null
				: movedValue(
						groupProperty,
						row.properties[groupName],
						fromValue(groups, from),
						toGroup.value
					);
		const moved: TMove = {
			row: from === to ? row : { ...row, properties: { ...row.properties, [groupName]: value } },
			from,
			to,
			index,
			until: Number.POSITIVE_INFINITY
		};
		setMoves((list) => [...list.filter((m) => m.row.path !== row.path), moved]);
		if (canOrder) {
			// The column's new order replaces its titles in the view's; other columns' stay
			const kept = (view.order ?? []).filter((t) => !titles.includes(t));
			views.updateView((v) => ({ ...v, order: [...kept, ...titles] }));
		}
		if (from !== to) {
			await tryOrTell(`Couldn't change ${groupName}`, () =>
				setRowValue(workspace, row, groupName, value)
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
		const values = groups.filter((g) => (g.key === key ? isHidden : hiddenByView.has(g.key)));
		const groupBy = { ...view.groupBy, hidden: values.map((g) => g.value) };
		// Showing the column without a value keeps it while it is empty; hiding it lets it go again
		if (key === NO_VALUE) {
			groupBy.showNoValue = isHidden ? null : true;
		}
		views.updateView((v) => ({ ...v, groupBy }));
	};

	/*
	 * Like Notion's, a card added with a column's New stays where it was typed, at the column's end, rather than
	 * moving to its title's place: it shows there at once, and on a board without a sort, whose order is the person's,
	 * the view's `order` gets it last among the column's cards, as a drag would put it
	 */
	const create = async (group: TBoardGroup, title: string): Promise<void> => {
		const full = { ...schema, properties };
		const thisTitle = thisPath == null ? null : baseName(thisPath);
		const { [groupName]: _filtered, ...rest } = newRowProperties(full, view, thisTitle);
		const value = groupProperty == null ? null : newValue(groupProperty, group.value);
		const preset = value == null ? rest : { ...rest, [groupName]: value };
		const column = (cards.get(group.key) ?? []).map((row) => row.title);
		const placeLast = (name: string, before?: string): void => {
			if (canOrder) {
				const titles = [...column.filter((t) => t !== name && t !== before), name];
				views.updateView((v) => ({
					...v,
					order: [...(v.order ?? []).filter((t) => !titles.includes(t) && t !== before), ...titles]
				}));
			}
		};
		const shown: TMove = {
			row: { path: `${NEW_CARD}${++newCardsRef.current}`, title, properties: preset },
			from: NEW_CARD,
			to: group.key,
			index: column.length,
			until: Number.POSITIVE_INFINITY
		};
		setMoves((list) => [...list, shown]);
		placeLast(title);
		const path = await createRow(workspace, folder, full, title, preset).catch((error: unknown) => {
			tellError("Couldn't add the page", error);
			return null;
		});
		// Rust names the page as it names every page, such as with " 2" beside a card of the same title
		const name = path == null ? title : baseName(path);
		if (path != null && name !== title) {
			placeLast(name, title);
		}
		const until = reload();
		setMoves((list) =>
			list.flatMap((m) =>
				m !== shown
					? [m]
					: path == null
						? []
						: [{ ...m, row: { ...m.row, path, title: name }, until }]
			)
		);
	};

	// MARK: - UI

	// Columns past the board's edge scroll sideways, with a fading edge and a scroll bar that stays, like Notion's
	const boardRef = React.useRef<HTMLDivElement>(null);
	const edges = useScrollEdges(boardRef, 'x');
	const breakOut = useBreakOut(boardRef, thisPath != null);
	const shown = columns.filter((p) => p !== groupProperty);
	const hiddenGroups = groups.filter((g) => hiddenByView.has(g.key));
	const carried = drag.dragging;
	return (
		<div
			ref={boardRef}
			role="list"
			aria-label="Board"
			{...edges}
			style={breakOut}
			className={cn(
				'scroll-fade-x scrollbar-x flex items-start gap-3 overflow-x-auto py-3 transition-opacity',
				fetched.isStale && 'opacity-70'
			)}
		>
			{fetched.error != null ? (
				<p role="alert" className="text-muted text-sm">
					Couldn't show these pages: {fetched.error}
				</p>
			) : null}
			{shownGroups.map((group) => {
				const rows = cards.get(group.key) ?? [];
				const total = counts.get(group.key) ?? group.count;
				const loaded = Math.min(total, caps.get(group.key) ?? BOARD_ROWS);
				// Moves not read back yet count where they were dropped
				const count =
					total +
					shownMoves.filter((m) => m.from !== m.to && m.to === group.key).length -
					shownMoves.filter((m) => m.from !== m.to && m.from === group.key).length;
				const color =
					groupProperty != null && typeof group.value === 'string' && hasOptions(groupProperty)
						? optionColor(groupProperty, group.value)
						: 'default';
				return (
					<section
						key={group.key}
						role="listitem"
						aria-label={groupLabel(group, groupName)}
						data-board-column={group.key}
						style={optionStyle(color)}
						className={cn(
							'group/column flex w-65 shrink-0 flex-col gap-1.5 rounded-lg p-1.5',
							// Notion's Color columns, on unless the view turns it off
							view.groupBy?.colors !== false &&
								'bg-[color:color-mix(in_oklab,var(--option-bg)_38%,transparent)]'
						)}
					>
						<header className="flex h-7 items-center gap-1.5 pr-0.5 pl-1">
							{page.groups == null ? (
								<span className="text-muted text-sm">All</span>
							) : (
								<GroupLabel value={group.value} property={groupProperty} name={groupName} />
							)}
							<span className="text-subtle text-xs tabular-nums">{count}</span>
							<span className="flex-1" />
							{views != null && page.groups != null ? (
								<IconButton
									label="Hide group"
									size="2xs"
									className="opacity-0 transition-opacity group-hover/column:opacity-100 focus-visible:opacity-100"
									onClick={() => setHidden(group.key, true)}
								>
									<EyeOffIcon />
								</IconButton>
							) : null}
							<IconButton
								label={`New page in ${groupLabel(group, groupName)}`}
								size="2xs"
								className="opacity-0 transition-opacity group-hover/column:opacity-100 focus-visible:opacity-100"
								onClick={() => setAdding(group.key)}
							>
								<PlusIcon />
							</IconButton>
						</header>
						<div role="list" aria-label="Pages" className="flex flex-col gap-1.5">
							{rows.map((row, i) => (
								<React.Fragment key={row.path}>
									{target?.key === group.key && target.index === i ? <DropLine /> : null}
									<BoardCard
										row={row}
										columns={shown}
										isCarried={carried?.item.row.path === row.path}
										onPointerDown={(e) => drag.start({ row, from: group.key }, e)}
										onOpen={(e) => {
											if (!drag.wasDropped()) {
												onOpenRow(row.path, e);
											}
										}}
									/>
								</React.Fragment>
							))}
							{target?.key === group.key && target.index >= rows.length ? <DropLine /> : null}
						</div>
						{total > loaded ? (
							<Button
								variant="ghost"
								size="xs"
								className="text-muted justify-start"
								onClick={() =>
									setCaps((current) => new Map(current).set(group.key, loaded + BOARD_ROWS))
								}
							>
								Load {Math.min(BOARD_ROWS, total - loaded)} more
							</Button>
						) : null}
						{adding === group.key ? (
							<NewCard
								onCreate={(title) => void create(group, title)}
								onDone={() => setAdding(null)}
							/>
						) : (
							<Button
								variant="ghost"
								size="xs"
								className={cn(
									'text-subtle justify-start',
									// In the column's colour, as Notion's New page is
									view.groupBy?.colors !== false &&
										color !== 'default' &&
										'text-[color:color-mix(in_oklab,var(--option-fg)_70%,transparent)]'
								)}
								onClick={() => setAdding(group.key)}
							>
								<PlusIcon />
								New
							</Button>
						)}
					</section>
				);
			})}
			{hiddenGroups.length > 0 ? (
				<section aria-label="Hidden groups" className="flex w-56 shrink-0 flex-col gap-0.5 p-1.5">
					<h3 className="text-subtle flex h-7 items-center px-1 text-sm">Hidden groups</h3>
					{hiddenGroups.map((group) => (
						<div
							key={group.key}
							className="group/hidden hover:bg-base-content/7 flex h-8 items-center gap-1.5 rounded px-1"
						>
							<GroupLabel value={group.value} property={groupProperty} name={groupName} />
							<span className="text-subtle text-xs tabular-nums">{group.count}</span>
							<span className="flex-1" />
							<IconButton
								label={`Show ${groupLabel(group, groupName)}`}
								size="2xs"
								className="opacity-0 transition-opacity group-hover/hidden:opacity-100 focus-visible:opacity-100"
								onClick={() => setHidden(group.key, false)}
							>
								<EyeIcon />
							</IconButton>
						</div>
					))}
				</section>
			) : null}
			{carried != null ? (
				<div style={carriedStyle(carried)}>
					<BoardCard row={carried.item.row} columns={shown} isLifted />
				</div>
			) : null}
		</div>
	);
};

interface TBoardViewProps {
	folder: string;
	schema: TDatabaseSchema;
	/** The view as its layout shows it, see `layoutView` */
	view: TView;
	properties: TProperty[];
	/** The properties each card shows */
	columns: TProperty[];
	/** The view's counting query: groups and their counts, no rows */
	page: RowPage;
	revision: number;
	thisPath: string | null;
	/** The views, for hiding groups and saving a dragged order; `null` where the view can't be changed */
	views: TViews | null;
	reload: () => number;
	onOpenRow: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
	/** The words typed in the view's search */
	search: string;
}

/**
 * A board in a page runs past the text column to the page's right edge, as Notion's does, so more of its columns
 * show while its first stays in line with the text. One in a column of the page stays inside it. Answers the
 * board's style.
 */
function useBreakOut(
	ref: React.RefObject<HTMLElement | null>,
	isInPage: boolean
): React.CSSProperties | undefined {
	const [room, setRoom] = React.useState(0);
	React.useLayoutEffect(() => {
		const board = ref.current;
		// Note: a page's columns are blocks of the editor's `column` kind
		if (!isInPage || board == null || board.closest('[data-kind="column"]') != null) {
			return;
		}
		let area = board.parentElement;
		while (area != null && !['auto', 'scroll'].includes(getComputedStyle(area).overflowY)) {
			area = area.parentElement;
		}
		const parent = board.parentElement;
		if (area == null || parent == null) {
			return;
		}
		const measure = (): void => {
			const right = area.getBoundingClientRect().left + area.clientWidth;
			setRoom(Math.max(0, Math.floor(right - parent.getBoundingClientRect().right)));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(area);
		observer.observe(parent);
		return () => observer.disconnect();
	}, [ref, isInPage]);
	return room > 0 ? { marginRight: -room, paddingRight: BREAK_OUT_END } : undefined;
}

// The room a board that runs to the page's edge leaves after its last column
const BREAK_OUT_END = 24;

// The key of the column of rows without a value
const NO_VALUE = groupKey(null);

// Cards a column shows before "Load more", like Notion's load limit
export const BOARD_ROWS = 50;

// Where a card added with a column's New comes from, and how the key of one not written yet starts
const NEW_CARD = '\u0000new:';

// Group types a card can be dragged between: the value it gets is the column's
const MOVABLE = new Set(['select', 'status', 'multi_select', 'checkbox']);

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
function boardGroups(page: RowPage, property: TProperty | undefined): TBoardGroup[] {
	if (page.groups == null) {
		return [{ value: null, count: page.matching, key: 'all', offset: 0 }];
	}
	let offset = 0;
	const groups = page.groups.map((g) => {
		const group = { ...g, key: groupKey(g.value), offset };
		offset += g.count;
		return group;
	});
	const empty = groups.find((g) => g.value == null);
	const rest = groups.filter((g) => g !== empty);
	if (empty != null) {
		return [...rest, empty];
	}
	const hasEmpty = property != null && property.type !== 'checkbox';
	return hasEmpty ? [...rest, { value: null, count: 0, key: NO_VALUE, offset }] : rest;
}

function hasOptions(property: TProperty): boolean {
	return (
		property.type === 'select' || property.type === 'status' || property.type === 'multi_select'
	);
}

function groupLabel(group: TBoardGroup, name: string): string {
	if (group.key === 'all') {
		return 'All';
	}
	if (group.value == null || group.value === '') {
		return `No ${name}`;
	}
	if (typeof group.value === 'boolean') {
		return group.value ? 'Checked' : 'Unchecked';
	}
	return String(group.value);
}

function fromValue(groups: TBoardGroup[], key: string): unknown {
	return groups.find((g) => g.key === key)?.value ?? null;
}

/**
 * The value a card dropped into the column of `to` gets: the option itself, or for a multi-select the list with
 * the value of the column it left swapped for it, like Notion
 */
function movedValue(property: TProperty, current: unknown, from: unknown, to: unknown): unknown {
	if (property.type === 'checkbox') {
		return to === true || to === 1;
	}
	if (property.type !== 'multi_select') {
		return to;
	}
	const list = readList(current).filter((item) => item !== from);
	if (to != null && !list.includes(String(to))) {
		list.push(String(to));
	}
	return list.length > 0 ? list : null;
}

/** The value a new card in the column of `value` gets, `null` in the column without a value */
function newValue(property: TProperty, value: unknown): unknown {
	if (value == null || value === '') {
		return null;
	}
	if (property.type === 'checkbox') {
		return value === true || value === 1;
	}
	return property.type === 'multi_select' || property.type === 'relation' ? [value] : value;
}

/** Rows in a dragged order, as the index orders them, so a drop shows before the rows are read again */
function ordered(rows: Row[], order: readonly string[] | null): Row[] {
	if (order == null || order.length === 0) {
		return rows;
	}
	const place = new Map(order.map((title, i) => [title, i]));
	return rows
		.map((row, i) => ({ row, i }))
		.sort(
			(a, b) =>
				(place.get(a.row.title) ?? Number.MAX_SAFE_INTEGER) -
					(place.get(b.row.title) ?? Number.MAX_SAFE_INTEGER) || a.i - b.i
		)
		.map(({ row }) => row);
}

/** The column and place under the pointer: before the first card whose middle is below it */
function dropAt(x: number, y: number): { key: string; index: number } | null {
	const column = dropTarget(x, y, 'data-board-column');
	const key = column?.dataset['boardColumn'];
	if (column == null || key == null) {
		return null;
	}
	const cards = Array.from(column.querySelectorAll<HTMLElement>('[data-board-card]')).filter(
		(card) => card.dataset['carried'] == null
	);
	const index = cards.findIndex((card) => {
		const rect = card.getBoundingClientRect();
		return y < rect.top + rect.height / 2;
	});
	return { key, index: index < 0 ? cards.length : index };
}

const DropLine: React.FC = () => (
	<div aria-hidden className="bg-primary -my-1 h-0.5 rounded-full" />
);

const BoardCard: React.FC<TBoardCardProps> = (props) => {
	const { row, columns, isCarried = false, isLifted = false, onPointerDown, onOpen } = props;
	const workspace = useWorkspace();
	const icon = usePageIcon(row.path);
	// A card not written yet has no file to name it
	const title = useShownTitle(
		row.path,
		row.path.startsWith(NEW_CARD) ? row.title : pageTitle(row.path)
	);
	// The card open in the peek is tinted, as the table tints its row
	const isPeeked = useCompute(workspace.$peek, (peek) => !isLifted && peek?.path === row.path, [
		row.path,
		isLifted
	]);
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
			onPointerDown={onPointerDown}
			onClick={(e) => onOpen?.(e)}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					onOpen?.();
				}
			}}
			className={cn(
				'bg-base-100 shadow-card flex cursor-default flex-col items-start gap-1.5 rounded-(--radius-card) border-[0.5px] border-(--card-edge) px-2.5 py-2 text-left transition-[background-color,opacity] duration-100 select-none hover:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]',
				isCarried && 'opacity-40',
				isLifted && 'shadow-(--sh-overlay)',
				isPeeked && PEEKED
			)}
		>
			<span className="text-base-content flex max-w-full items-start gap-1.5 text-sm font-medium">
				{icon != null ? <IconGlyph icon={icon} owner={row.path} className="mt-0.5" /> : null}
				<span className="line-clamp-3 min-w-0 break-words">{title}</span>
			</span>
			<RowProperties row={row} columns={columns} isStacked />
		</div>
	);
};

// The card open in the peek, tinted like the table's row
const PEEKED =
	'bg-[color:color-mix(in_oklch,var(--primary)_7%,var(--base-100))] hover:bg-[color:color-mix(in_oklch,var(--primary)_10%,var(--base-100))]';

interface TBoardCardProps {
	row: Row;
	columns: TProperty[];
	/** The card's place while its copy is carried */
	isCarried?: boolean;
	/** The copy under the pointer */
	isLifted?: boolean;
	onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
	onOpen?: (event?: React.MouseEvent) => void;
}

/**
 * Notion's new card at a column's foot: type a name and Enter adds it and starts the next one, so keys typed on are
 * never lost. Escape or leaving it adds what is typed and ends it; an empty name adds nothing.
 */
const NewCard: React.FC<{ onCreate: (title: string) => void; onDone: () => void }> = (props) => {
	const { onCreate, onDone } = props;
	const [title, setTitle] = React.useState('');
	// Escape ends it once; the blur that follows as it goes away doesn't add the name again
	const isDoneRef = React.useRef(false);
	const add = (): void => {
		const name = title.trim();
		setTitle('');
		if (name !== '') {
			onCreate(name);
		}
	};
	const finish = (): void => {
		if (isDoneRef.current) {
			return;
		}
		isDoneRef.current = true;
		add();
		onDone();
	};
	return (
		<div className="bg-base-100 shadow-card rounded-(--radius-card) border-[0.5px] border-(--card-edge) px-2.5 py-2">
			<input
				autoFocus
				value={title}
				onChange={(e) => setTitle(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
						e.preventDefault();
						add();
					}
					if (e.key === 'Escape') {
						e.stopPropagation();
						finish();
					}
				}}
				onBlur={finish}
				placeholder="Type a name…"
				aria-label="New page name"
				className="text-base-content placeholder:text-faint w-full bg-transparent text-sm font-medium outline-none"
			/>
		</div>
	);
};
