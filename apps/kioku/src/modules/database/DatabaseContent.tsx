import { useEventCallback } from 'feature-react/state';
import React from 'react';
import {
	ArrowDownIcon,
	Button,
	EllipsisIcon,
	IconButton,
	ListFilterIcon,
	Menu,
	MenuContent,
	MenuGroup,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger,
	TriangleAlertIcon,
	tryOrTell
} from '@/components';
import type { Row, RowGroup } from '@/environment';
import { cn } from '@/lib';
import { useWorkspace } from '../workspace';
import { DEFAULT_VIEW, viewProblems, type TDatabaseSchema } from './database';
import { layoutOf } from './layouts';
import type { TDatabaseControls, TViews } from './properties/PropertyMenu';
import { NewRow } from './rows/NewRow';
import { NewRowButton } from './rows/NewRowButton';
import { orderAfterDrop } from './rows/row-order';
import { rowItems, withEdits, type TCellEdit } from './rows/row-window';
import { RowMenu, useRowMenu } from './rows/RowMenu';
import { createRow, isFilteredOut, setRowValue } from './rows/rows';
import { useOpenRow } from './rows/use-open-row';
import type { useViewRows } from './rows/use-view-rows';
import { useBreakOut } from './use-break-out';
import { VIEW_BLOCK_LIMITS } from './use-database';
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
		loadLimit = null,
		search = '',
		onClearSearch,
		isInPage = false
	} = props;
	const { properties } = rows;
	// The view as Rust works out its layout shows it, and the properties it shows
	const view = shown?.view ?? DEFAULT_VIEW;
	const layout = layoutOf(view);
	const workspace = useWorkspace();
	const [collapsed, setCollapsed] = React.useState<ReadonlySet<string>>(() => new Set());
	const { error, isStale, revision, reload, count, showRows, loadMore } = rows;
	// Edits show at once, until the rows read after their write arrive
	const [edits, setEdits] = React.useState<TPendingEdit[]>([]);
	const page = React.useMemo(
		() =>
			rows.page == null
				? null
				: withEdits(
						rows.page,
						edits.filter((edit) => edit.until > revision)
					),
		[rows.page, edits, revision]
	);
	const columns = React.useMemo(
		() => (shown?.columns ?? []).flatMap((name) => properties.find((p) => p.name === name) ?? []),
		[shown, properties]
	);
	const groups = page?.groups;
	const openRow = useOpenRow(
		view,
		() => page?.rows.map((row) => row.path) ?? [],
		// Only a database's own page keeps the view's setting; a view block's block has no place for it
		controls == null || views == null
			? undefined
			: (open) => views.updateView((v) => ({ ...v, open }))
	);
	const items = React.useMemo(() => rowItems(groups, count, collapsed), [groups, count, collapsed]);
	// A full-page database's table runs to the window's edge, as Notion's does, so wide tables show more columns.
	// Measured once its rows show, since the content isn't drawn while they load.
	const contentRef = React.useRef<HTMLDivElement>(null);
	const breakOut = useBreakOut(contentRef, controls != null && layout.breaksOut && page != null, 0);
	// Rows picked by their checkboxes or a cell range, which bulk actions and the row menu act on
	const [selected, setSelected] = React.useState<ReadonlySet<string>>(NO_ROWS);
	const rowMenu = useRowMenu();
	// A right-click on a row or card opens its menu; on one of the selected rows, the menu acts on all of them
	const onContextMenu = (event: React.MouseEvent): void => {
		const target = event.target as HTMLElement;
		const path = target.closest('[data-row-path]')?.getAttribute('data-row-path');
		if (path == null || target.closest('input, textarea, [contenteditable="true"]') != null) {
			return;
		}
		rowMenu.open(event, selected.has(path) ? [...selected] : [path]);
	};
	const menu = <RowMenu target={rowMenu.target} onClose={rowMenu.close} onOpen={openRow} />;

	// A refused write, such as a value another app changed meanwhile, is told and the rows are read again, so cells
	// show what is on disk rather than the edit
	const onSetValue = useEventCallback((row: Row, name: string, value: unknown) => {
		const edit: TPendingEdit = { path: row.path, name, value, until: Number.POSITIVE_INFINITY };
		const isOther = (e: TPendingEdit): boolean => e.path !== row.path || e.name !== name;
		setEdits((list) => [...list.filter((e) => isOther(e) && e.until > revision), edit]);
		void tryOrTell(`Couldn't change ${name}`, () => setRowValue(workspace, row, name, value)).then(
			() => {
				const until = reload();
				setEdits((list) => list.map((e) => (e === edit ? { ...e, until } : e)));
			}
		);
	});
	const onRename = useEventCallback((row: Row, title: string) => {
		void tryOrTell("Couldn't rename the page", () => workspace.pages.rename(row.path, title)).then(
			reload
		);
	});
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
		// The first query of a big database reads every row into the index
		return (
			<p role="status" aria-busy="true" className="text-subtle mt-6 animate-pulse text-sm">
				Loading pages…
			</p>
		);
	}
	const groupName = view.groupBy?.property ?? '';
	const groupProperty = properties.find((p) => p.name === groupName);
	/*
	 * A new row named `title` with the values the view's filters ask for, and in `group` the group's value, as a
	 * board's column's New gives it. Like a board's card, a row added at the foot of a view without a sort stays where
	 * it was typed, last in the view's order after the rows it shows, as Notion's does: a drop at the end, placed by
	 * `orderAfterDrop` from the rows fetched, so a scrolled table's window never jumps to the top. Where those rows don't
	 * reach the last, a view with an order takes the row at its end, and one without leaves it to the title order.
	 */
	const createIn = async (group: RowGroup | null, title: string): Promise<void> => {
		const place = {
			view,
			group: group == null ? null : { property: groupName, value: group.value },
			thisPath
		};
		const isCreated = await tryOrTell("Couldn't add the page", () =>
			createRow(workspace, folder, { ...schema, properties }, title, place)
		);
		if (isCreated && group == null && view.sorts.length === 0 && views != null) {
			const run = {
				titles: page.rows.map((row) => row.title).filter((t) => t !== title),
				isFromStart: page.offset === 0,
				isToEnd: page.offset + page.rows.length >= page.matching
			};
			views.updateView((v) => {
				const placed = run.isToEnd
					? orderAfterDrop(v.order ?? [], run, [title], run.titles.length)
					: null;
				const order = placed ?? v.order?.filter((t) => t !== title).concat(title);
				return order == null ? v : { ...v, order };
			});
		}
		reload();
	};
	const isHiddenByFilters = isFilteredOut(page, search);
	const foot = (
		<>
			{isHiddenByFilters ? (
				<FilteredOut
					onEditFilters={controls?.editFilters}
					newPage={
						<NewRowButton
							folder={folder}
							schema={schema}
							properties={properties}
							view={view}
							thisPath={thisPath}
							variant="outline"
							onCreated={reload}
						/>
					}
				/>
			) : page.matching === 0 && page.total > 0 ? (
				<NoMatches search={search} onClearSearch={onClearSearch} />
			) : null}
			{page.matching > count ? (
				<div className="flex h-(--h-row-lg) items-center gap-0.5 px-1">
					<Button variant="ghost" size="xs" onClick={loadMore} className="text-muted">
						<ArrowDownIcon />
						Load more
					</Button>
					{loadLimit != null ? <LoadLimitMenu {...loadLimit} /> : null}
				</div>
			) : null}
			{/* A grouped view has a "New page" in each group instead, as Notion's */}
			{groups == null && layout.newPage === 'foot' && !isHiddenByFilters ? (
				<NewRow onCreate={(title) => createIn(null, title)} />
			) : null}
		</>
	);

	return (
		<div
			ref={contentRef}
			style={layout.breaksOut ? breakOut : undefined}
			data-break-out={layout.breaksOut && breakOut != null ? '' : undefined}
			className={cn(
				'group/content transition-opacity',
				// A layout that fetches its groups' rows itself dims by its own queries
				isStale && layout.rows !== 'groups' && 'opacity-70'
			)}
			onContextMenu={onContextMenu}
		>
			{menu}
			<ViewProblems messages={viewProblems(schema, view.name)} />
			<layout.View
				folder={folder}
				schema={schema}
				schemas={schemas}
				view={view}
				query={shown.query}
				properties={properties}
				columns={columns}
				page={page}
				items={items}
				revision={revision}
				groupProperty={groupProperty}
				groupName={groupName}
				collapsed={collapsed}
				thisPath={thisPath}
				controls={controls}
				views={views}
				search={search}
				isInPage={isInPage}
				selected={selected}
				onSelectRows={setSelected}
				foot={foot}
				reload={reload}
				onOpenRow={openRow}
				onRowMenu={rowMenu.openAt}
				onShowRows={showRows}
				onToggleGroup={onToggleGroup}
				onSetValue={onSetValue}
				onRename={onRename}
				onCreateIn={createIn}
			/>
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
	/** The rows a view in a page shows before "Load more", which its menu beside "Load more" sets */
	loadLimit?: TLoadLimit | null;
	/** The words typed in the view's search, which a board queries its cards with too */
	search?: string;
	/** Empties the view's search, which a search that finds nothing offers */
	onClearSearch?: () => void;
	/** A view block, whose left is the page's block handles rather than room for row checkboxes */
	isInPage?: boolean;
}

/** A search that finds nothing says so in the rows' place, with Notion's Clear search beside it */
const NoMatches: React.FC<{ search: string; onClearSearch?: () => void }> = (props) => {
	const { search, onClearSearch } = props;
	return (
		<div className="flex min-h-(--h-row-lg) flex-wrap items-center gap-x-1 py-1 pr-2 pl-2">
			<span className="text-subtle text-sm">No pages match “{search.trim()}”</span>
			{onClearSearch != null ? (
				<Button variant="ghost" size="xs" onClick={onClearSearch} className="text-muted">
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

interface TLoadLimit {
	value: number;
	onChange: (limit: number) => void;
}

/** Notion's "Show on first load" beside "Load more": how many rows a view in a page shows at first */
const LoadLimitMenu: React.FC<TLoadLimit> = (props) => {
	const { value, onChange } = props;
	return (
		<Menu>
			<MenuTrigger render={<IconButton label="Load limit" size="xs" />}>
				<EllipsisIcon />
			</MenuTrigger>
			<MenuContent>
				<MenuGroup>
					<MenuLabel>Show on first load</MenuLabel>
					<MenuRadioGroup
						value={String(value)}
						onValueChange={(next: string) => onChange(Number(next))}
					>
						{VIEW_BLOCK_LIMITS.map((limit) => (
							<MenuRadioItem key={limit} value={String(limit)} closeOnClick>
								{limit} pages
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				</MenuGroup>
			</MenuContent>
		</Menu>
	);
};

interface TPendingEdit extends TCellEdit {
	/** The rows' revision from which on they show the write, infinite while it runs */
	until: number;
}

/**
 * What Rust found wrong with the shown view, or with database.yaml as a whole, in the view's place like Notion's
 * notices: the view shows without the parts it names until the file is fixed
 */
const ViewProblems: React.FC<{ messages: string[] }> = (props) => {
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
					<TriangleAlertIcon className="text-accent mt-px size-(--icon-sm) shrink-0" />
					<span>{message}</span>
				</p>
			))}
		</div>
	);
};
