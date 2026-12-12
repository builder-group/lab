import { useCompute, useEventCallback } from 'feature-react/state';
import React from 'react';
import {
	Alert,
	Button,
	ListFilterIcon,
	PlusIcon,
	TriangleAlertIcon,
	tryOrTell
} from '@/components';
import type { Row, RowGroup } from '@/environment';
import { cn } from '@/lib';
import {
	moveToTrash,
	nodeOf,
	openMode,
	useIsReadOnly,
	useWorkspace,
	type TOpenPagesIn,
	type TTypedTitle
} from '../workspace';
import { DEFAULT_VIEW, type TDatabaseSchema } from './database';
import { layoutOf } from './layouts';
import type { TDatabaseControls, TViews } from './properties/PropertyMenu';
import { LoadMoreRow, NewRow } from './rows/FootRow';
import { RowSelection, RowSelectionContext, useRowMarquee } from './rows/row-selection';
import {
	keptPlace,
	listedCount,
	rowItems,
	rowsAt,
	withEdits,
	type TPendingEdit
} from './rows/row-window';
import { RowMenu, useRowMenu } from './rows/RowMenu';
import { isFilteredOut, setRowValue } from './rows/rows';
import { SelectionBar } from './rows/SelectionBar';
import { useOpenRow } from './rows/use-open-row';
import type { useViewRows } from './rows/use-view-rows';
import { useBreakOut } from './use-break-out';
import { useHeld } from './use-held';
import type { TShownView } from './views/view-query';

/**
 * A view's rows in its layout, grouped when the view groups, with "Load more" when the view shows only its first
 * rows and a new row at the end. It takes the rows from `useViewRows`, so a page can show a database's view the
 * same way, and hands every layout the same props, see `TLayoutProps`; a board fetches its cards itself.
 */
export const DatabaseContent: React.FC<TDatabaseContentProps> = (props) => {
	const {
		folder,
		schema,
		schemas,
		rows,
		shown,
		thisPath = null,
		controls = null,
		views = null,
		search = '',
		onClearSearch,
		problems = [],
		isInPage = false
	} = props;
	const { properties, held } = rows;
	// The view as Rust works out its layout shows it, and the properties it shows
	const view = shown?.view ?? DEFAULT_VIEW;
	const layout = layoutOf(view);
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const [collapsed, setCollapsed] = React.useState<ReadonlySet<string>>(() => new Set());
	const { error, isStale, revision, reload, count, showRows, loadMore } = rows;
	// Edits show at once, until the rows read after their write arrive
	const [edits, setEdits] = React.useState<TPendingEdit[]>([]);
	const withValues = React.useMemo(
		() =>
			rows.page == null
				? null
				: withEdits(
						rows.page,
						edits.filter((edit) => edit.until > revision)
					),
		[rows.page, edits, revision]
	);
	// Rust's rows once no value is being written, since rows read before a write lands still show the old values
	const isWriting = edits.some((edit) => edit.until > revision);
	const [answer, setAnswer] = React.useState(rows.page);
	if (!isWriting && answer !== rows.page) {
		setAnswer(rows.page);
	}
	// The rows as a drop put them, into another group with its value too, until Rust's rows after it, see `useHeld`
	const [page, holdPage] = useHeld(withValues, answer);
	const columns = React.useMemo(
		() => (shown?.columns ?? []).flatMap((name) => properties.find((p) => p.name === name) ?? []),
		[shown, properties]
	);
	const groups = page?.groups;
	// The rows of a layout that fetches them itself, see `TLayoutProps.onListRows`
	const listedRef = React.useRef<readonly Row[] | null>(null);
	// Also as state, for the selection bar's rows on a board
	const [listed, setListed] = React.useState<readonly Row[] | null>(null);
	const onListRows = React.useCallback((rows: readonly Row[] | null): void => {
		listedRef.current = rows;
		setListed(rows);
	}, []);
	// From the view as it is when the peek's mode changes, not as it was when the row opened
	const setOpenMode = useEventCallback((open: TOpenPagesIn) =>
		views?.updateView((v) => ({ ...v, open }))
	);
	const openRow = useOpenRow(
		view,
		() => (listedRef.current ?? page?.rows ?? []).map((row) => row.path),
		views == null ? undefined : setOpenMode
	);
	const items = React.useMemo(() => rowItems(groups, count, collapsed), [groups, count, collapsed]);
	// A full-page database's table runs to the window's edge, as Notion's does, so wide tables show more columns.
	// Measured once its rows show, since the content isn't drawn while they load.
	const contentRef = React.useRef<HTMLDivElement>(null);
	const breakOut = useBreakOut(contentRef, controls != null && layout.breaksOut && page != null, 0);
	// Rows picked by their checkboxes or a cell range, which bulk actions and the row menu act on
	const [picked, setPicked] = React.useState<ReadonlySet<string>>(NO_ROWS);
	// A row moved to Trash or away leaves the selection, as Notion's does, so the bar and the checkboxes count only rows
	// that are there
	const paths = useCompute(workspace.tree.$files, (files) => new Set(files.map((f) => f.path)));
	const selected = React.useMemo(() => {
		const kept = [...picked].filter((path) => paths.has(path));
		return kept.length === picked.size ? picked : new Set(kept);
	}, [picked, paths]);
	// For good, so one brought back from Trash isn't selected again
	if (selected !== picked) {
		setPicked(selected);
	}
	const anchorRef = React.useRef<string | null>(null);
	const selection = React.useMemo(
		() =>
			new RowSelection(
				selected,
				setPicked,
				() => (listed ?? page?.rows ?? []).map((row) => row.path),
				anchorRef
			),
		[selected, page, listed]
	);
	const [trashed, setTrashed] = React.useState<readonly string[]>([]);
	const onTrash = useEventCallback((rows: string[]): void => {
		setTrashed(rows);
		void moveToTrash(workspace, ...rows.map((path) => nodeOf(workspace, path)));
	});
	// Backspace or Delete on selected rows, which asks first when more than one would go
	const [asking, setAsking] = React.useState<string[]>([]);
	const [isAsking, setIsAsking] = React.useState(false);
	const onDeleteRows = useEventCallback((rows: string[]): void => {
		if (rows.length <= 1) {
			onTrash(rows);
			return;
		}
		setAsking(rows);
		setIsAsking(true);
	});
	const ask = (
		<Alert
			open={isAsking}
			title={`Move ${asking.length} pages to Trash?`}
			message="Undo brings them back."
			actions={[
				{
					label: 'Move to Trash',
					isDestructive: true,
					onAction: () => {
						setIsAsking(false);
						onTrash(asking);
					}
				}
			]}
			onCancel={() => setIsAsking(false)}
		/>
	);
	const marquee = useRowMarquee(contentRef, selected, setPicked);
	// The keys on selected cards or rows outside a table's grid, which takes its own
	const onKeyDown = (event: React.KeyboardEvent): void => {
		// Within the view, since a view block sits in the page's editable text
		const field = (event.target as Element).closest(
			'[role="grid"], input, textarea, [contenteditable="true"]'
		);
		if (selected.size === 0 || (field != null && event.currentTarget.contains(field))) {
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			setPicked(NO_ROWS);
		} else if ((event.key === 'Backspace' || event.key === 'Delete') && !isReadOnly) {
			event.preventDefault();
			onDeleteRows([...selected]);
		}
	};
	const rowMenu = useRowMenu();
	// A right-click on a row or card opens its menu, marking it while open; on one of the selected rows, the menu acts
	// on all of them. A field being typed in keeps the system's menu; only one inside the row counts, since a view block
	// sits inside the page's editor, whose whole body is editable.
	const onContextMenu = (event: React.MouseEvent): void => {
		const target = event.target as HTMLElement;
		const row = target.closest('[data-row-path]');
		const path = row?.getAttribute('data-row-path');
		const field = target.closest('input, textarea, [contenteditable="true"]');
		if (row == null || path == null || (field != null && row.contains(field))) {
			return;
		}
		rowMenu.open(event, selected.has(path) ? [...selected] : [path], row);
	};
	const menu = (
		<RowMenu
			target={rowMenu.target}
			onClose={rowMenu.close}
			onOpen={openRow}
			onTrash={onTrash}
			openAs={openMode(view.open)}
		/>
	);

	// A refused write, such as a value another app changed meanwhile, is told and the rows are read again, so cells
	// show what is on disk rather than the edit
	const onSetValue = useEventCallback((row: Row, name: string, value: unknown) => {
		const edit: TPendingEdit = { path: row.path, name, value, until: Number.POSITIVE_INFINITY };
		const isOther = (e: TPendingEdit): boolean => e.path !== row.path || e.name !== name;
		setEdits((list) => [...list.filter((e) => isOther(e) && e.until > revision), edit]);
		const write = tryOrTell(`Couldn't change ${name}`, () =>
			setRowValue(workspace, schema, row, name, value)
		);
		void held.cx.write(row.path, write, keptPlace(page, row)).then((until) => {
			setEdits((list) => list.map((e) => (e === edit ? { ...e, until } : e)));
		});
	});
	const onSetSelected = useEventCallback((rows: Row[], name: string, value: unknown): void => {
		void workspace.history.joined(async () => {
			for (const row of rows) {
				onSetValue(row, name, value);
			}
		});
	});
	const onRename = useEventCallback(async (row: Row, title: TTypedTitle): Promise<void> => {
		const write = tryOrTell("Couldn't rename the page", () =>
			workspace.renameAsTyped(row.path, title)
		);
		await held.cx.write(row.path, write);
	});
	const onFocusRow = React.useCallback(
		(path: string | null, column?: number) => held.cx.focus(path, column),
		[held.cx]
	);
	const onToggleGroup = useEventCallback((key: string): void =>
		setCollapsed((current) => {
			const next = new Set(current);
			if (!next.delete(key)) {
				next.add(key);
			}
			return next;
		})
	);

	if (error != null) {
		return (
			<p role="alert" className="text-muted py-3 text-sm">
				Couldn't show these pages: {error}
			</p>
		);
	}
	if (page == null || shown == null) {
		// The first query of a big database reads every row into the index. The line shows after a moment, so a quick
		// read shows nothing.
		return (
			<p role="status" aria-busy="true" className="text-subtle animate-delayed-in mt-6 text-sm">
				Loading pages…
			</p>
		);
	}
	const groupName = view.groupBy?.property ?? '';
	const groupProperty = properties.find((p) => p.name === groupName);
	const subGroupName = view.subGroupBy?.property ?? '';
	const subGroupProperty = properties.find((p) => p.name === subGroupName);
	const addRow = (
		group: RowGroup | null = null,
		sub: RowGroup | null = null,
		below: string | null = null
	): void => held.addRow({ group, sub, below, isOpened: layout.opensNewPage });
	const isHiddenByFilters = isFilteredOut(page, search);
	const foot = (
		<>
			{isHiddenByFilters ? (
				<FilteredOut
					onEditFilters={controls?.editFilters}
					newPage={
						isReadOnly ? null : (
							<Button
								variant="outline"
								onClick={() => addRow()}
								className="text-subtle text-(length:--content-table)"
							>
								<PlusIcon />
								New
							</Button>
						)
					}
				/>
			) : page.matching === 0 && page.total > 0 ? (
				<NoMatches search={search} onClearSearch={onClearSearch} />
			) : null}
			{listedCount(page) > count ? <LoadMoreRow onLoad={loadMore} /> : null}
			{/* A grouped view has a "New page" in each group instead, as Notion's */}
			{groups == null && layout.newPage === 'foot' && !isHiddenByFilters ? (
				<NewRow onAdd={() => addRow()} />
			) : null}
		</>
	);

	return (
		<div
			ref={contentRef}
			style={layout.breaksOut ? breakOut : undefined}
			data-break-out={layout.breaksOut && breakOut != null ? '' : undefined}
			className={cn(
				'group/content transition-opacity outline-none',
				// A layout that fetches its groups' rows itself dims by its own queries
				isStale && layout.rows !== 'groups' && 'opacity-70'
			)}
			onContextMenu={onContextMenu}
			onPointerDown={marquee.onPointerDown}
			onKeyDown={onKeyDown}
			// Takes the keys after a rectangle selected rows, so Escape and Backspace act on them
			tabIndex={-1}
		>
			{menu}
			{ask}
			{marquee.marquee}
			{selected.size > 0 && !isReadOnly ? (
				<SelectionBar
					folder={folder}
					rows={listed?.filter((row) => selected.has(row.path)) ?? rowsAt(page, selected)}
					count={selected.size}
					properties={properties}
					onSet={onSetSelected}
					onTrash={() => onTrash([...selected])}
					onMore={(button) => {
						const box = button.getBoundingClientRect();
						rowMenu.openAt([...selected], box.left, box.bottom, button);
					}}
					onClear={() => setPicked(NO_ROWS)}
				/>
			) : null}
			<ViewProblems messages={problems} />
			<RowSelectionContext value={selection}>
				<layout.View
					folder={folder}
					schema={schema}
					schemas={schemas}
					view={view}
					query={shown.query}
					properties={properties}
					columns={columns}
					page={page}
					onLand={holdPage}
					items={items}
					revision={revision}
					groupProperty={groupProperty}
					groupName={groupName}
					subGroupProperty={subGroupProperty}
					subGroupName={subGroupName}
					collapsed={collapsed}
					thisPath={thisPath}
					controls={controls}
					views={views}
					search={search}
					isInPage={isInPage}
					selected={selected}
					onSelectRows={setPicked}
					foot={foot}
					reload={reload}
					onListRows={onListRows}
					onOpenRow={openRow}
					onTrash={onTrash}
					trashed={trashed}
					onRowMenu={rowMenu.openAt}
					onShowRows={showRows}
					onToggleGroup={onToggleGroup}
					edits={edits}
					onSetValue={onSetValue}
					onRename={onRename}
					newRow={held.newRow}
					isNewRowPlaced={held.isNewRowPlaced}
					held={held.inPage}
					onAddRow={addRow}
					onAddRows={held.addRows}
					onFocusRow={onFocusRow}
					onDeleteRows={onDeleteRows}
				/>
			</RowSelectionContext>
		</div>
	);
};

const NO_ROWS: ReadonlySet<string> = new Set();

interface TDatabaseContentProps {
	folder: string;
	schema: TDatabaseSchema;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	/** What the view shows, as Rust works it out, `null` until it answers, see `useShownView` */
	shown: TShownView | null;
	rows: ReturnType<typeof useViewRows>;
	/** The page showing the view, which `contains: $this` means */
	thisPath?: string | null;
	/** Header menus that change views and properties, on the database's own page */
	controls?: TDatabaseControls | null;
	/** The views, for what a board changes in its view, such as hidden groups and a dragged order */
	views?: TViews | null;
	/** The words typed in the view's search, which a board queries its cards with too */
	search?: string;
	/** Empties the view's search, which a search that finds nothing offers */
	onClearSearch?: () => void;
	/** What Rust found that changes what the view shows, see `viewProblems` */
	problems?: readonly string[];
	/** A view block, whose left is the page's block handles rather than room for row checkboxes */
	isInPage?: boolean;
}

/** A search that finds nothing says so in the rows' place, with Notion's Clear search beside it */
const NoMatches: React.FC<{ search: string; onClearSearch?: () => void }> = (props) => {
	const { search, onClearSearch } = props;
	return (
		<div className="flex min-h-(--row-h) flex-wrap items-center gap-x-1 py-1 pr-2 pl-2">
			<span className="text-subtle text-sm">No pages match “{search.trim()}”</span>
			{onClearSearch != null ? (
				<Button variant="ghost" onClick={onClearSearch} className="text-muted">
					Clear search
				</Button>
			) : null}
		</div>
	);
};

/**
 * Where a view's filters hide every row, Notion's two outlined buttons sit centered under the header instead of rows:
 * Edit filters, which opens the filters' chips, and New, a page with the values the filters ask for
 */
const FilteredOut: React.FC<{ onEditFilters?: () => void; newPage: React.ReactNode }> = (props) => {
	const { onEditFilters, newPage } = props;
	return (
		<div className="flex flex-wrap items-center justify-center gap-2 pt-5 pb-3">
			{onEditFilters != null ? (
				<Button
					variant="outline"
					onClick={onEditFilters}
					className="text-subtle text-(length:--content-table)"
				>
					<ListFilterIcon />
					Edit filters
				</Button>
			) : null}
			{newPage}
		</div>
	);
};

/**
 * What Rust found wrong with the shown view, or with its file as a whole, in the view's place like Notion's notices:
 * the view shows without the parts it names until the file is fixed
 */
const ViewProblems: React.FC<{ messages: readonly string[] }> = (props) => {
	const { messages } = props;
	if (!messages.length) {
		return null;
	}
	return (
		<div aria-label="View problems" className="flex flex-col gap-0.5 px-1 py-1.5">
			{messages.map((message) => (
				<p
					key={message}
					role="note"
					className="text-muted flex items-start gap-1.5 text-xs leading-snug"
				>
					<TriangleAlertIcon className="text-accent size-icon-sm mt-px shrink-0" />
					<span>{message}</span>
				</p>
			))}
		</div>
	);
};
