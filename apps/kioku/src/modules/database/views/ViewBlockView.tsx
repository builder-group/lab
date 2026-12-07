import React from 'react';
import {
	DatabaseIcon,
	IconButton,
	PLACE_ICONS,
	PlusIcon,
	SearchList,
	tellError,
	Trash2Icon,
	tryOrTell,
	type TSearchListItem
} from '@/components';
import {
	commands,
	deviceRecord,
	type BlockView,
	type ViewBlockChange,
	type ViewSource
} from '@/environment';
import { useWhileShown } from '@/hooks';
import { cn, errorMessage, foldText, rankMatch } from '@/lib';
import { PageIcon, useWorkspace } from '../../workspace';
import { databaseChoices, DEFAULT_VIEW, type TDatabaseChoice, type TView } from '../database';
import { DatabaseContent } from '../DatabaseContent';
import { openFilterChip, openFilters, useChipBar } from '../filters/FilterBar';
import { layoutOf } from '../layouts';
import type { TDatabaseControls, TViews } from '../properties/PropertyMenu';
import { NewRowButton } from '../rows/NewRowButton';
import { useViewRows } from '../rows/use-view-rows';
import {
	useDatabaseFolders,
	useDatabaseSchema,
	useDatabaseSchemas,
	VIEW_BLOCK_ROWS
} from '../use-database';
import {
	blockChange,
	useViewBlocks,
	viewBlockChange,
	type TViewBlockChange,
	type TViewBlockSpec,
	type TViewBlockTab
} from './view-block';
import { inLayout, useShownViews, viewRequest } from './view-query';
import { ViewBar } from './ViewBar';

/**
 * A database view inside a page, from a ` ```kioku-view ` block, like Notion's linked view: the database's name as a
 * heading, which renames it, then the same toolbar and header menus as the database's page, the rows and a new row
 * at the end. Its view, filters, sorts, grouping, columns and their widths are written back into the block. A view
 * that fails to show says why in its place, and the rest of the page stays.
 */
export const ViewBlockView: React.FC<TViewBlockViewProps> = (props) => (
	<ViewBlockErrorBoundary source={props.source}>
		<ViewBlockContent {...props} />
	</ViewBlockErrorBoundary>
);

// What a block shows before Rust first reads it
const UNREAD: TViewBlockSpec = { database: null, view: null, filters: [], isUngrouped: false };

// The tab of every row without a saved view's settings, shown when no saved view shows every row
const ALL_LABEL = 'All';

/** Whether a saved view shows every row, filtering none out */
function isAllRows(view: TView): boolean {
	return !view.filters.length && !view.groups?.length;
}

interface TViewBlockViewProps {
	/** The block's YAML */
	source: string;
	/** The page showing the block, which `$this` means */
	thisPath: string;
	readOnly: boolean;
	isSelected?: boolean;
	onSourceChange: (source: string) => void;
	onRemove: () => void;
	/**
	 * Writes a change of the view, in its tab when it has tabs, where the block is kept, as an embed showing it writes
	 * it into its original; left out, the change is written into `source`
	 */
	writeChange?: (tab: number | null, change: ViewBlockChange) => Promise<void>;
	/** Where the view puts how it runs its block menu's Open as page and Open in side peek */
	actionsRef?: React.RefObject<((id: string) => boolean) | null>;
}

const ViewBlockContent: React.FC<TViewBlockViewProps> = (props) => {
	const {
		source,
		thisPath,
		readOnly,
		isSelected = false,
		onSourceChange,
		onRemove,
		writeChange,
		actionsRef
	} = props;
	const workspace = useWorkspace();
	const schemas = useDatabaseSchemas();
	// Rust reads the block; a change shows the block read last until it answers
	const block = useViewBlocks([source])?.[0] ?? null;
	const tabs = block?.tabs ?? null;
	const isTitleHidden = block?.isTitleHidden === true;
	const [tabIndex, selectTab] = useShownTab(thisPath, tabs);
	const tab = tabs?.[tabIndex] ?? null;
	const spec = tab?.view ?? block?.view ?? UNREAD;
	// By title and icon, as Notion's "Link to a database" lists them
	const choices = databaseChoices(schemas.keys(), (f) => workspace.tree.titleOf(f));
	const named = useDatabaseFolders(
		[spec.database, ...(tabs ?? []).map((t) => t.view.database)],
		schemas
	);
	const folder = folderOf(spec.database, named);
	// The block menu's Open as page and Open in side peek open the database, as Notion's linked view's do
	React.useEffect(() => {
		if (actionsRef == null) {
			return;
		}
		actionsRef.current = (id) => {
			if (folder == null) {
				return false;
			}
			if (id === 'open-page') {
				workspace.tabs.open(folder);
				return true;
			}
			if (id === 'open-peek') {
				workspace.peek({ path: folder, rows: [folder], mode: 'side_peek' });
				return true;
			}
			return false;
		};
		return () => {
			actionsRef.current = null;
		};
	}, [actionsRef, folder, workspace]);
	const schema = folder == null ? null : (schemas.get(folder) ?? null);
	const { editSchema, reload: reloadSchema } = useDatabaseSchema(folder ?? '');
	const views = React.useMemo(() => schema?.views ?? [DEFAULT_VIEW], [schema]);
	// A block without `view:` shows every row, as the database's first view that filters nothing does. That view
	// stands for it, so the tabs never show an All beside a Table that shows the same, as Notion's never do.
	// A block that changes the layout, such as a board of a database whose first view is a table, keeps its All
	const allRows = React.useMemo(
		() =>
			views.find((v) => isAllRows(v) && (spec.type == null || layoutOf(v).type === spec.type)) ??
			null,
		[views, spec.type]
	);
	const shownSpec = React.useMemo(
		() => (spec.view == null && allRows != null ? { ...spec, view: allRows.name } : spec),
		[spec, allRows]
	);
	const limit = spec.limit ?? VIEW_BLOCK_ROWS;
	// Not saved in the block, as in Notion
	const [search, setSearch] = React.useState('');
	// What the block's view shows, and each other tab's, as Rust composes a block with its saved view
	const requests = React.useMemo(() => {
		if (folder == null || schema == null) {
			return null;
		}
		const shownRequest = viewRequest(folder, schema, blockSource(shownSpec), thisPath, search);
		if (tabs == null) {
			return [shownRequest];
		}
		return tabs.map((t, i) => {
			if (i === tabIndex) {
				return shownRequest;
			}
			const other = folderOf(t.view.database, named);
			const otherSchema = other == null ? null : (schemas.get(other) ?? null);
			return viewRequest(other ?? '', otherSchema, blockSource(t.view));
		});
	}, [folder, schema, shownSpec, thisPath, search, tabs, tabIndex, named, schemas]);
	const answers = useShownViews(requests);
	const shownView = answers?.[tabs == null ? 0 : tabIndex] ?? null;
	const view = shownView?.view ?? DEFAULT_VIEW;
	const rows = useViewRows(schema, shownView, limit);
	const chips = useChipBar(true);
	// A database made here takes the caret in its name, to be named as Notion's new one is
	const [isNaming, setIsNaming] = React.useState(false);
	const stopNaming = React.useCallback(() => setIsNaming(false), []);
	// Its database is on screen while it shows, so ⌘Z here takes back changes made to it; not in a tab kept hidden
	useWhileShown(
		() => (folder != null ? workspace.places.showDatabase(folder) : undefined),
		[workspace, folder]
	);

	// Rust writes a change into the block's YAML, one after another, each into the text the last one left
	const sourceRef = React.useRef(source);
	const writingRef = React.useRef<Promise<void>>(Promise.resolve());
	React.useEffect(() => {
		sourceRef.current = source;
	}, [source]);
	const change = (next: TViewBlockChange): void => {
		const tab = tabs == null ? null : tabIndex;
		writingRef.current = writingRef.current
			.then(async () => {
				if (writeChange != null) {
					await writeChange(tab, blockChange(next));
					return;
				}
				const written = await commands.withViewBlock(
					workspace.root,
					sourceRef.current,
					tab,
					blockChange(next)
				);
				sourceRef.current = written;
				onSourceChange(written);
			})
			.catch((error: unknown) => tellError("Couldn't change the view", error));
	};

	// A new database goes in the page's folder of subpages, as Notion keeps it inside the page
	const create = (title: string): void => {
		const inside = workspace.tree.entry(thisPath)?.companion ?? thisPath;
		void tryOrTell("Couldn't make the database", async () => {
			change({ database: await workspace.maker.createDatabase(inside, title, false) });
			setIsNaming(true);
		});
	};

	if (block == null) {
		return null;
	}
	if (folder == null || schema == null) {
		return (
			<DatabasePicker
				choices={choices}
				missing={spec.database}
				isLoading={!schemas.size || named == null}
				readOnly={readOnly}
				isSelected={isSelected}
				onPick={(picked) => change({ database: picked })}
				onCreate={create}
				onRemove={onRemove}
			/>
		);
	}

	const saved =
		shownSpec.view == null ? null : (views.find((v) => v.name === shownSpec.view) ?? null);
	const viewLabel = tab?.name ?? saved?.name ?? ALL_LABEL;
	const title = workspace.tree.pageTitle(folder);
	// The editors change this block only: its own filters, and a sort, grouping and columns replacing the view's
	const { groups: _viewGroups, ...composed } = view;
	const local: TView = {
		...composed,
		name: viewLabel,
		filters: spec.filters,
		...(spec.groups != null ? { groups: spec.groups } : {})
	};
	// A block with tabs shows its own tabs. A block of one view shows the database's saved views, after All when
	// none of them shows every row.
	const oneViewTabs =
		allRows != null
			? views
			: [{ ...DEFAULT_VIEW, name: ALL_LABEL }, ...views.filter((v) => v.name !== ALL_LABEL)];
	const tabViews =
		tabs != null
			? tabs.map((t, i) =>
					i === tabIndex ? local : { ...(answers?.[i]?.view ?? DEFAULT_VIEW), name: t.name }
				)
			: oneViewTabs.map((v) => (v.name === local.name ? local : v));
	const activeIndex = tabs != null ? tabIndex : tabViews.findIndex((v) => v === local);
	const localViews: TViews = {
		views: tabViews,
		view: local,
		layout: layoutOf(local),
		activeIndex,
		select: (name) => {
			if (tabs != null) {
				selectTab(
					Math.max(
						0,
						tabs.findIndex((t) => t.name === name)
					)
				);
				return;
			}
			// All, or the view that stands for it, is the block without `view:`
			const isAll = allRows != null ? name === allRows.name : name === ALL_LABEL;
			change({ view: isAll ? null : name });
		},
		flush: () => Promise.resolve(),
		updateView: (update) => change(viewBlockChange(local, update(local), saved ?? DEFAULT_VIEW)),
		columns: shownView?.columns ?? [],
		inLayout: (next, layout) => inLayout(folder, schema, next, layout.type),
		addView: () => '',
		renameView: () => undefined,
		removeView: () => undefined
	};
	const { page } = rows;
	const total = page?.total ?? 0;
	const matching = page?.matching ?? 0;
	const count = page == null ? '' : matching === total ? String(total) : `${matching} of ${total}`;
	const countLabel = `${matching} ${matching === 1 ? 'page' : 'pages'}`;
	// The header's menus and widths change this block's view, and its properties change the database
	const controls: TDatabaseControls | null = readOnly
		? null
		: {
				views: localViews,
				editSchema,
				reload: reloadSchema,
				openFilter: (property) => openFilterChip(localViews, chips, property, rows.properties),
				editFilters: () => openFilters(localViews, chips)
			};

	return (
		<section
			aria-label={`${title} · ${viewLabel}`}
			className={cn(
				'group/view-block rounded transition-shadow',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			{/* The same toolbar as the database's page, compact, so a view reads the same wherever it shows */}
			{readOnly ? (
				<>
					{isTitleHidden ? null : (
						<ViewBlockTitle folder={folder} readOnly isNaming={false} onNamed={stopNaming} />
					)}
					<header
						className={cn(
							'flex h-9 items-center gap-1',
							!layoutOf(view).hasTopLine && 'border-base-content/11 border-b-[0.5px]'
						)}
					>
						<span className="text-muted truncate text-xs">{viewLabel}</span>
						<span className="flex-1" />
						<span role="status" aria-label={countLabel} className="sr-only">
							{count}
						</span>
					</header>
				</>
			) : (
				<ViewBar
					views={localViews}
					properties={rows.properties}
					count={count}
					countLabel={countLabel}
					chips={chips}
					search={search}
					onSearch={setSearch}
					canEditViews={false}
					isCompact
					title={
						isTitleHidden ? undefined : (
							<ViewBlockTitle
								folder={folder}
								readOnly={false}
								isNaming={isNaming}
								onNamed={stopNaming}
							/>
						)
					}
					titleSwitch={{
						isShown: !isTitleHidden,
						onChange: (isShown) => change({ isTitleHidden: !isShown })
					}}
					loadLimit={{
						value: limit,
						onChange: (next) => change({ limit: next === VIEW_BLOCK_ROWS ? null : next })
					}}
					open={
						<IconButton label={`Open ${title}`} onClick={() => workspace.tabs.open(folder)}>
							<PLACE_ICONS.full_page />
						</IconButton>
					}
					trailing={(isNarrow) => (
						// In a narrow column New is its "+"
						<NewRowButton
							folder={folder}
							schema={schema}
							properties={rows.properties}
							view={view}
							thisPath={thisPath}
							variant={isNarrow ? 'icon' : 'split'}
							onCreated={rows.reload}
						/>
					)}
				/>
			)}
			<DatabaseContent
				folder={folder}
				schema={schema}
				schemas={schemas}
				shown={shownView}
				rows={rows}
				thisPath={thisPath}
				search={search}
				onClearSearch={() => setSearch('')}
				isInPage
				controls={controls}
				views={readOnly ? null : localViews}
			/>
		</section>
	);
};

/**
 * The database's name over its view, a heading as Notion's linked view has, which renames the database's folder as
 * the title of its page does. One just made here takes the caret. Enter and Esc leave it, keeping what was typed; a
 * refused rename keeps the old name and says why.
 */
const ViewBlockTitle: React.FC<TViewBlockTitleProps> = (props) => {
	const { folder, readOnly, isNaming, onNamed } = props;
	const workspace = useWorkspace();
	const inputRef = React.useRef<HTMLInputElement>(null);
	const title = workspace.tree.titleOf(folder);
	const [draft, setDraft] = React.useState(title);
	const [draftFor, setDraftFor] = React.useState(title);
	if (draftFor !== title) {
		setDraftFor(title);
		setDraft(title);
	}

	React.useEffect(() => {
		const input = inputRef.current;
		if (isNaming && input != null) {
			input.focus();
			input.setSelectionRange(input.value.length, input.value.length);
			onNamed();
		}
	}, [isNaming, onNamed]);

	const commit = (next: string): void => {
		if (next.trim() === title || next.trim() === '') {
			setDraft(title);
			return;
		}
		void tryOrTell("Couldn't rename the database", () => workspace.pages.rename(folder, next)).then(
			(isRenamed) => {
				if (!isRenamed) {
					setDraft(title);
				}
			}
		);
	};

	const shown = title === '' ? 'New database' : title;
	return (
		<div className="flex h-10 min-w-0 items-center gap-1.5">
			<PageIcon path={folder} kind="database" size="title" className="shrink-0" />
			{readOnly ? (
				<h3 className={cn(VIEW_BLOCK_TITLE, 'truncate')}>{shown}</h3>
			) : (
				<h3 aria-label={shown} className="min-w-0 flex-1">
					<input
						ref={inputRef}
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						onBlur={(e) => commit(e.currentTarget.value)}
						onKeyDown={(e) => {
							if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'Escape') {
								e.preventDefault();
								e.currentTarget.blur();
							}
						}}
						placeholder="New database"
						aria-label="Database title"
						className={cn(VIEW_BLOCK_TITLE, 'w-full')}
					/>
				</h3>
			)}
		</div>
	);
};

interface TViewBlockTitleProps {
	folder: string;
	readOnly: boolean;
	/** Focuses the name, for a database just made */
	isNaming: boolean;
	onNamed: () => void;
}

// Notion's linked view's title: the page's third heading size, bold
const VIEW_BLOCK_TITLE =
	'text-base-content placeholder:text-faint bg-transparent text-(length:--content-h3) leading-tight font-bold outline-none';

/** The folder a block's `database:` names, from `useDatabaseFolders`' answer */
function folderOf(
	database: string | null | undefined,
	named: ReadonlyMap<string, string | null> | null
): string | null {
	return database == null ? null : (named?.get(database) ?? null);
}

// A block's view as the source Rust composes with its saved view
function blockSource(spec: TViewBlockSpec): ViewSource {
	return { kind: 'block', block: spec as BlockView };
}

/**
 * The tab a block with tabs shows, remembered on this device by the page and the block's tab names, as the
 * database's page remembers its view
 */
function useShownTab(
	pagePath: string,
	tabs: TViewBlockTab[] | null
): [number, (index: number) => void] {
	const workspace = useWorkspace();
	const names = tabs?.map((t) => t.name).join('\u0000') ?? null;
	const key = names == null ? null : `${workspace.root}:${pagePath}:${names}`;
	const readTab = (): number => (key == null ? 0 : SHOWN_TAB.at(key).read());
	const [shown, setShown] = React.useState(() => ({ key, index: readTab() }));
	const index = shown.key === key ? shown.index : readTab();
	const count = tabs?.length ?? 0;
	const select = (next: number): void => {
		setShown({ key, index: next });
		if (key != null) {
			SHOWN_TAB.at(key).write(next);
		}
	};
	return [count > 0 ? Math.min(index, count - 1) : 0, select];
}

// The tab a block with tabs shows, per workspace, page and the block's tab names
const SHOWN_TAB = deviceRecord({
	name: 'view-block-tab',
	version: 1,
	is: (value): value is number => Number.isInteger(value) && (value as number) >= 0,
	fallback: 0
});

// Note: React catches render errors only in class components
class ViewBlockErrorBoundary extends React.Component<
	TViewBlockErrorBoundaryProps,
	TViewBlockErrorBoundaryState
> {
	override state: TViewBlockErrorBoundaryState = { error: null, source: this.props.source };

	static getDerivedStateFromError(error: unknown): Partial<TViewBlockErrorBoundaryState> {
		return { error: errorMessage(error) };
	}

	static getDerivedStateFromProps(
		props: TViewBlockErrorBoundaryProps,
		state: TViewBlockErrorBoundaryState
	): TViewBlockErrorBoundaryState | null {
		// An edit to the block tries again
		return props.source === state.source ? null : { error: null, source: props.source };
	}

	override componentDidCatch(error: unknown): void {
		console.error(error);
	}

	override render(): React.ReactNode {
		if (this.state.error != null) {
			return (
				<p role="alert" className="text-muted flex h-9 items-center gap-1.5 text-sm">
					<DatabaseIcon className="text-faint size-(--icon-sm) shrink-0" />
					Couldn't show this view: {this.state.error}
				</p>
			);
		}
		return this.props.children;
	}
}

interface TViewBlockErrorBoundaryProps {
	source: string;
	children: React.ReactNode;
}

interface TViewBlockErrorBoundaryState {
	error: string | null;
	source: string;
}

/**
 * A new database view's choices, like Notion's `/database` panel: a new database named for what is typed, or one of
 * the workspace's databases. A view whose database is gone says so
 * and offers the same.
 */
const DatabasePicker: React.FC<TDatabasePickerProps> = (props) => {
	const { choices, missing, isLoading, readOnly, isSelected, onPick, onCreate, onRemove } = props;
	const [query, setQuery] = React.useState('');
	if (isLoading && missing != null) {
		return (
			<p className="text-subtle flex h-9 animate-pulse items-center gap-1.5 text-sm">
				<DatabaseIcon className="text-faint size-(--icon-sm) shrink-0" />
				{missing}
			</p>
		);
	}
	const typed = query.trim();
	const named = typed === '' ? '' : ` “${typed}”`;
	const needle = foldText(typed);
	const items: TSearchListItem<string>[] = [
		{
			value: NEW_DATABASE,
			label: `New database${named}`,
			content: (
				<>
					<PlusIcon />
					{`New database${named}`}
				</>
			)
		},
		...choices
			.filter(
				(c) =>
					needle === '' || rankMatch(c.title, needle) != null || rankMatch(c.folder, needle) != null
			)
			.map((c) => ({
				value: c.folder,
				label: c.title,
				group: 'Link to a database',
				content: (
					<>
						<PageIcon path={c.folder} kind="database" />
						<span className="truncate">{c.title}</span>
						{c.detail != null ? (
							<span className="text-subtle ml-auto max-w-[50%] shrink-0 truncate pl-2 text-xs">
								{c.detail}
							</span>
						) : null}
					</>
				)
			}))
	];
	return (
		<section
			aria-label="View block"
			className={cn(
				'border-base-content/11 bg-base-content/4 rounded-(--radius-card) border-[0.5px] p-1',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			<div className="flex h-(--h-row-lg) items-center gap-1.5 px-2">
				<DatabaseIcon className="text-faint size-(--icon-sm)" />
				<p className="text-muted flex-1 text-sm">
					{missing == null ? 'New database' : `No database named “${missing}”`}
				</p>
				{readOnly ? null : (
					<IconButton label="Delete" size="xs" onClick={onRemove}>
						<Trash2Icon />
					</IconButton>
				)}
			</div>
			{readOnly ? null : (
				<SearchList
					className="max-h-64"
					items={items}
					isFiltered
					query={query}
					onQueryChange={setQuery}
					onSelect={(value) => {
						if (value === NEW_DATABASE) {
							onCreate(typed);
						} else {
							onPick(value);
						}
					}}
					placeholder="Name a new database, or search…"
					emptyText="No databases"
				/>
			)}
		</section>
	);
};

// The picker's row that makes a database rather than picking one; no folder's path starts with a NUL
const NEW_DATABASE = '\u0000new';

interface TDatabasePickerProps {
	/** The databases to link to, by title, see `databaseChoices` */
	choices: TDatabaseChoice[];
	missing: string | null;
	isLoading: boolean;
	readOnly: boolean;
	isSelected: boolean;
	onPick: (folder: string) => void;
	/** Makes a database named `title` to show in the page */
	onCreate: (title: string) => void;
	onRemove: () => void;
}
