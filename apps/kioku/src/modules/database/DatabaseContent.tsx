import { useEventCallback } from 'feature-react/state';
import React from 'react';
import {
	ArrowDownIcon,
	Button,
	EllipsisIcon,
	EmptyState,
	IconButton,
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
import { baseName, useWorkspace } from '../workspace';
import { BoardView } from './BoardView';
import {
	layoutView,
	newRowProperties,
	shownProperties,
	viewProblems,
	type TDatabaseSchema,
	type TView
} from './database';
import { GalleryView } from './GalleryView';
import { ListView } from './ListView';
import { NewRow } from './NewRow';
import type { TDatabaseControls, TViews } from './PropertyMenu';
import { rowItems, withEdits, type TCellEdit } from './row-window';
import { RowMenu, useRowMenu } from './RowMenu';
import { createRow, groupValue, setRowValue } from './rows';
import { TABLE_FRAME_END, TableView } from './TableView';
import { useBreakOut } from './use-break-out';
import { EMBED_LIMITS, rowSections, type useViewRows } from './use-database';
import { useOpenRow } from './use-open-row';

/**
 * A view's rows as a table, board, list or gallery, grouped when the view groups, with "Load more" when the view
 * shows only its first rows and a new row at the end. It takes the rows from `useViewRows`, so a page can show a
 * database's view the same way; a board fetches its cards itself.
 */
export const DatabaseContent: React.FC<TDatabaseContentProps> = (props) => {
	const {
		folder,
		schema,
		schemas,
		rows,
		thisPath = null,
		controls = null,
		views = null,
		loadLimit = null,
		search = '',
		onClearSearch,
		isInPage = false
	} = props;
	const { properties } = rows;
	const view = React.useMemo(() => layoutView(props.view, properties), [props.view, properties]);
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
	const columns = React.useMemo(() => shownProperties(view, properties), [view, properties]);
	const groups = page?.groups;
	const wrapped = React.useMemo(() => new Set(view.wrap ?? []), [view.wrap]);
	const openRow = useOpenRow(
		view,
		() => page?.rows.map((row) => row.path) ?? [],
		// Only a database's own page keeps the view's setting; an embedded view's block has no place for it
		controls == null || views == null
			? undefined
			: (open) => views.updateView((v) => ({ ...v, open }))
	);
	const items = React.useMemo(() => rowItems(groups, count, collapsed), [groups, count, collapsed]);
	// A full-page database's table runs to the window's edge, as Notion's does, so wide tables show more columns.
	// Measured once its rows show, since the content isn't drawn while they load.
	const contentRef = React.useRef<HTMLDivElement>(null);
	const breakOut = useBreakOut(
		contentRef,
		controls != null && (view.type ?? 'table') === 'table' && page != null,
		0
	);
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

	// A refused write, such as a row that changed outside Kioku, is told and the rows are read again, so cells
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
		void tryOrTell("Couldn't rename the page", () => workspace.rename(row.path, title)).then(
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
	if (page == null) {
		// The first query of a big database reads every row into the index
		return <p className="text-subtle mt-6 animate-pulse text-sm">Loading pages…</p>;
	}
	const groupName = view.groupBy?.property ?? '';
	const groupProperty = properties.find((p) => p.name === groupName);
	const type = view.type ?? 'table';
	// A new row named `title` with the values the view's filters ask for, and in `group` the group's value, as a
	// board's column's New gives it
	const createIn = async (group: RowGroup | null, title: string): Promise<void> => {
		const full = { ...schema, properties };
		const thisTitle = thisPath == null ? null : baseName(thisPath);
		const preset = newRowProperties(full, view, thisTitle);
		const value =
			group != null && groupProperty != null ? groupValue(groupProperty, group.value) : null;
		await tryOrTell("Couldn't add the page", () =>
			createRow(
				workspace,
				folder,
				full,
				title,
				value == null ? preset : { ...preset, [groupName]: value }
			)
		);
		reload();
	};
	if (type === 'board') {
		return (
			<div onContextMenu={onContextMenu}>
				{menu}
				<ViewProblems messages={viewProblems(schema, view.name)} />
				<BoardView
					folder={folder}
					schema={schema}
					view={view}
					properties={properties}
					columns={columns}
					page={page}
					revision={revision}
					thisPath={thisPath}
					views={views}
					reload={reload}
					onOpenRow={openRow}
					search={search}
				/>
			</div>
		);
	}

	return (
		<div
			ref={contentRef}
			style={type === 'table' ? breakOut : undefined}
			data-break-out={type === 'table' && breakOut != null ? '' : undefined}
			className={cn('group/content transition-opacity', isStale && 'opacity-70')}
			onContextMenu={onContextMenu}
		>
			{menu}
			<ViewProblems messages={viewProblems(schema, view.name)} />
			{type === 'table' ? (
				<TableView
					folder={folder}
					page={page}
					items={items}
					columns={columns}
					properties={properties}
					schemas={schemas}
					groupProperty={groupProperty}
					groupName={groupName}
					controls={controls}
					wrapped={wrapped}
					widths={view.widths}
					// Only a database's own page keeps widths; an embedded view's block has no place for them yet
					onResizeColumn={
						controls == null || views == null
							? null
							: (name, width) =>
									views.updateView((v) => ({ ...v, widths: { ...v.widths, [name]: width } }))
					}
					openIn={view.open}
					onOpenRow={openRow}
					onShowRows={showRows}
					onToggleGroup={onToggleGroup}
					onSetValue={onSetValue}
					onRename={onRename}
					selected={selected}
					onSelectRows={setSelected}
					// Only a database's own page has room left of its table; an embedded view's is the page's block handles
					hasRowBoxes={controls != null && !isInPage}
					onCreateIn={createIn}
				/>
			) : type === 'list' ? (
				<ListView
					page={page}
					items={items}
					columns={columns}
					groupProperty={groupProperty}
					groupName={groupName}
					onShowRows={showRows}
					onToggleGroup={onToggleGroup}
					onOpenRow={openRow}
					onCreateIn={createIn}
				/>
			) : (
				<GalleryView
					sections={rowSections(page)}
					columns={columns}
					properties={properties}
					preview={view.preview}
					cardSize={view.cardSize}
					groupProperty={groupProperty}
					groupName={groupName}
					collapsed={collapsed}
					onToggleGroup={onToggleGroup}
					onOpenRow={openRow}
					onCreateIn={createIn}
				/>
			)}
			{/* A table's frame closes under "New page", its last row */}
			<div className={cn(type === 'table' && TABLE_FRAME_END)}>
				{page.matching === 0 && page.total > 0 ? (
					<NoMatches
						search={search}
						onClearSearch={onClearSearch}
						onClearFilters={
							views != null && view.filters.length > 0
								? () => views.updateView((v) => ({ ...v, filters: [] }))
								: undefined
						}
					/>
				) : null}
				{page.matching > count ? (
					<div className="flex h-8 items-center gap-0.5 px-1">
						<Button variant="ghost" size="xs" onClick={loadMore} className="text-muted">
							<ArrowDownIcon />
							Load more
						</Button>
						{loadLimit != null ? <LoadLimitMenu {...loadLimit} /> : null}
					</div>
				) : null}
				{/* A grouped table or list has a "New page" in each group instead, and a gallery a card, as Notion's */}
				{groups == null && type !== 'gallery' ? (
					<NewRow onCreate={(title) => createIn(null, title)} />
				) : null}
			</div>
		</div>
	);
};

const NO_ROWS: ReadonlySet<string> = new Set();

interface TDatabaseContentProps {
	folder: string;
	schema: TDatabaseSchema;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	view: TView;
	rows: ReturnType<typeof useViewRows>;
	/** The page showing the view, which `contains: this` means */
	thisPath?: string | null;
	/** Header menus that change views and properties, on the database's own page */
	controls?: TDatabaseControls | null;
	/** The views, for what a board changes in its view, such as hidden groups and a dragged order */
	views?: TViews | null;
	/** The rows a view in a page shows before "Load more", which its menu beside "Load more" sets */
	loadLimit?: TLoadLimit | null;
	/** The words typed in the view's search, which a board queries its cards with too */
	search?: string;
	/** Empties the view's search, which a view without matches offers */
	onClearSearch?: () => void;
	/** A view embedded in a page, whose left is the page's block handles rather than room for row checkboxes */
	isInPage?: boolean;
}

/**
 * A view without matching rows says why, the search or the filters, with the way out, as Notion's "Clear search".
 * "New page" stays below it.
 */
const NoMatches: React.FC<{
	search: string;
	onClearSearch?: () => void;
	onClearFilters?: () => void;
}> = (props) => {
	const { search, onClearSearch, onClearFilters } = props;
	const isSearch = search.trim() !== '';
	const clear = isSearch ? onClearSearch : onClearFilters;
	return (
		<div className="flex flex-col items-center gap-2 px-2 py-6">
			<EmptyState
				variant="list"
				className="py-0"
				title={isSearch ? `No pages match “${search.trim()}”` : 'No pages match the filters'}
			/>
			{clear != null ? (
				<Button size="sm" onClick={clear}>
					{isSearch ? 'Clear search' : 'Clear filters'}
				</Button>
			) : null}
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
						{EMBED_LIMITS.map((limit) => (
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
