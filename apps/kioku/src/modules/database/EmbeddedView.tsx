import React from 'react';
import {
	ArrowUpRightIcon,
	Button,
	DatabaseIcon,
	FileTextIcon,
	IconButton,
	PlusIcon,
	SearchList,
	Trash2Icon,
	tryOrTell,
	type TSearchListItem
} from '@/components';
import { cn, errorMessage, foldText, rankMatch } from '@/lib';
import { PageIcon, pageTitle, useWorkspace } from '../workspace';
import { DEFAULT_VIEW, resolveDatabase, type TDatabaseSchema, type TView } from './database';
import { DatabaseContent } from './DatabaseContent';
import {
	embedChange,
	embedView,
	parseEmbed,
	parseEmbedTabs,
	withEmbed,
	type TEmbedChange,
	type TEmbedTab
} from './embed';
import { useChipBar } from './FilterBar';
import { NewRowButton } from './NewRowButton';
import type { TViews } from './PropertyMenu';
import { EMBED_ROWS, useDatabaseSchemas, useViewRows } from './use-database';
import { ViewBar } from './ViewBar';

/**
 * A database view inside a page, from a ` ```kioku-view ` block, like Notion's linked view: the database's name,
 * then the same toolbar as the database's page, the rows and a new row at the end. Its view, filters, sorts,
 * grouping and columns are written back into the block. A view that fails to show says why in its place, and the
 * rest of the page stays.
 */
export const EmbeddedView: React.FC<TEmbeddedViewProps> = (props) => (
	<EmbedErrorBoundary source={props.source}>
		<EmbeddedViewContent {...props} />
	</EmbedErrorBoundary>
);

// The first tab, the database's rows without a saved view's settings
const ALL_LABEL = 'All';

interface TEmbeddedViewProps {
	/** The block's YAML */
	source: string;
	/** The page showing the block, which `this` means */
	thisPath: string;
	readOnly: boolean;
	isSelected?: boolean;
	onSourceChange: (source: string) => void;
	onRemove: () => void;
}

const EmbeddedViewContent: React.FC<TEmbeddedViewProps> = (props) => {
	const { source, thisPath, readOnly, isSelected = false, onSourceChange, onRemove } = props;
	const workspace = useWorkspace();
	const schemas = useDatabaseSchemas();
	const tabs = React.useMemo(() => parseEmbedTabs(source), [source]);
	const [tabIndex, selectTab] = useShownTab(thisPath, tabs);
	const single = React.useMemo(() => parseEmbed(source), [source]);
	const tab = tabs?.[tabIndex] ?? null;
	const spec = tab?.spec ?? single;
	const folders = React.useMemo(() => [...schemas.keys()].sort(), [schemas]);
	const folder = spec.database == null ? null : resolveDatabase(spec.database, folders);
	const schema = folder == null ? null : (schemas.get(folder) ?? null);
	const views = React.useMemo(() => schema?.views ?? [DEFAULT_VIEW], [schema]);
	const view = React.useMemo(() => embedView(spec, views), [spec, views]);
	const limit = spec.limit ?? EMBED_ROWS;
	const rows = useViewRows(folder ?? '', schema, view, thisPath, limit);
	const chips = useChipBar(true);

	const change = (next: TEmbedChange): void =>
		onSourceChange(withEmbed(source, next, rows.properties, tabs == null ? undefined : tabIndex));

	// A new database goes in the page's folder of subpages, as Notion keeps it inside the page
	const create = (isPage: boolean, title: string): void => {
		const inside = thisPath.replace(/\.md$/i, '');
		void tryOrTell("Couldn't make the database", async () => {
			if (isPage) {
				// A full-page database opens in the tab instead of showing in the page, so the block goes first
				onRemove();
				await workspace.createDatabase(inside, title);
			} else {
				change({ database: await workspace.createDatabase(inside, title, false) });
			}
		});
	};

	if (folder == null || schema == null) {
		return (
			<DatabasePicker
				folders={folders}
				missing={spec.database}
				isLoading={!schemas.size}
				readOnly={readOnly}
				isSelected={isSelected}
				onPick={(picked) => change({ database: picked })}
				onCreate={create}
				onRemove={onRemove}
			/>
		);
	}

	const saved = spec.view == null ? null : (views.find((v) => v.name === spec.view) ?? null);
	const viewLabel = tab?.name ?? saved?.name ?? 'All';
	const title = pageTitle(folder);
	// The editors change this block only: its own filters, and a sort, grouping and columns replacing the view's
	const { groups: _viewGroups, ...shown } = view;
	const local: TView = {
		...shown,
		name: viewLabel,
		filters: spec.filters.filters,
		...(spec.filters.groups != null ? { groups: spec.filters.groups } : {})
	};
	// A block with tabs shows its own tabs. A block of one view shows All, then the database's saved views.
	const tabViews =
		tabs != null
			? tabs.map((t, i) =>
					i === tabIndex
						? local
						: { ...embedView(t.spec, viewsOf(t.spec.database, folders, schemas)), name: t.name }
				)
			: savedViewTabs(views, saved, local);
	const activeIndex = tabs != null ? tabIndex : tabViews.findIndex((v) => v === local);
	const localViews: TViews = {
		views: tabViews,
		view: local,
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
			change({ view: name === ALL_LABEL && !views.some((v) => v.name === name) ? null : name });
		},
		change: () => undefined,
		updateView: (update) => change(embedChange(local, update(local), saved ?? DEFAULT_VIEW)),
		addView: () => '',
		renameView: () => undefined,
		removeView: () => undefined
	};
	const { page } = rows;
	const total = page?.total ?? 0;
	const matching = page?.matching ?? 0;
	const count = page == null ? '' : matching === total ? String(total) : `${matching} of ${total}`;
	const countLabel = `${matching} ${matching === 1 ? 'page' : 'pages'}`;
	// Long enough never to fold to a letter; in a narrow column only its icon stays, which opens it as the name does
	const name = (isNarrow: boolean): React.ReactNode => (
		<Button
			variant="ghost"
			aria-label={title}
			title={isNarrow ? title : undefined}
			onClick={() => workspace.open(folder)}
			className={cn(
				'-ml-2 text-sm font-semibold [--intent-text:var(--fg)]',
				isNarrow ? 'shrink-0' : 'max-w-48 min-w-24 shrink'
			)}
		>
			<PageIcon path={folder} kind="database" />
			{isNarrow ? null : <span className="truncate">{title}</span>}
		</Button>
	);

	return (
		<section
			aria-label={`${title} · ${viewLabel}`}
			className={cn(
				'group/embed rounded transition-shadow',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			{/* The same toolbar as the database's page, compact, so a view reads the same wherever it shows */}
			{readOnly ? (
				<header className="border-border-2 flex h-9 items-center gap-1 border-b-[0.5px]">
					{name(false)}
					<span className="text-muted-foreground-1 truncate text-xs">{viewLabel}</span>
					<span className="flex-1" />
					<span
						aria-label={countLabel}
						className="text-muted-foreground-2 text-xs whitespace-nowrap tabular-nums"
					>
						{count}
					</span>
				</header>
			) : (
				<ViewBar
					views={localViews}
					properties={rows.properties}
					count={count}
					countLabel={countLabel}
					chips={chips}
					leading={name}
					canEditViews={false}
					isCompact
					trailing={(isNarrow) => (
						<>
							{/* In a narrow column the database's name opens it, and New is its "+" */}
							{isNarrow ? null : (
								<IconButton label={`Open ${title}`} onClick={() => workspace.open(folder)}>
									<ArrowUpRightIcon />
								</IconButton>
							)}
							<NewRowButton
								folder={folder}
								schema={schema}
								properties={rows.properties}
								view={view}
								thisPath={thisPath}
								isCompact={isNarrow}
								onCreated={rows.reload}
							/>
						</>
					)}
				/>
			)}
			<DatabaseContent
				folder={folder}
				schema={schema}
				schemas={schemas}
				view={view}
				rows={rows}
				thisPath={thisPath}
				views={readOnly ? null : localViews}
				loadLimit={
					readOnly
						? null
						: {
								value: limit,
								onChange: (next) => change({ limit: next === EMBED_ROWS ? null : next })
							}
				}
			/>
		</section>
	);
};

/** A one-view block's tabs: All, then the database's saved views, the shown one carrying the block's settings */
function savedViewTabs(views: TView[], saved: TView | null, local: TView): TView[] {
	const tabs = [{ ...DEFAULT_VIEW, name: ALL_LABEL }, ...views.filter((v) => v.name !== ALL_LABEL)];
	const activeIndex =
		saved == null
			? 0
			: Math.max(
					0,
					tabs.findIndex((v) => v.name === saved.name)
				);
	return tabs.map((v, i) => (i === activeIndex ? local : v));
}

function viewsOf(
	database: string | null,
	folders: readonly string[],
	schemas: ReadonlyMap<string, TDatabaseSchema>
): TView[] {
	const folder = database == null ? null : resolveDatabase(database, folders);
	return (folder == null ? null : schemas.get(folder)?.views) ?? [DEFAULT_VIEW];
}

/**
 * The tab a block with tabs shows, remembered on this device by the page and the block's tab names, as the
 * database's page remembers its view
 */
function useShownTab(
	pagePath: string,
	tabs: TEmbedTab[] | null
): [number, (index: number) => void] {
	const workspace = useWorkspace();
	const names = tabs?.map((t) => t.name).join('\u0000') ?? null;
	const key = names == null ? null : `kioku:embed-tab:${workspace.root}:${pagePath}:${names}`;
	const [shown, setShown] = React.useState(() => ({ key, index: readTab(key) }));
	const index = shown.key === key ? shown.index : readTab(key);
	const count = tabs?.length ?? 0;
	const select = (next: number): void => {
		setShown({ key, index: next });
		if (key == null) {
			return;
		}
		try {
			localStorage.setItem(key, String(next));
		} catch {
			// Without storage the tab stays shown until the page closes
		}
	};
	return [count > 0 ? Math.min(index, count - 1) : 0, select];
}

function readTab(key: string | null): number {
	if (key == null) {
		return 0;
	}
	try {
		const stored = Number(localStorage.getItem(key));
		return Number.isInteger(stored) && stored > 0 ? stored : 0;
	} catch {
		return 0;
	}
}

// Note: React catches render errors only in class components
class EmbedErrorBoundary extends React.Component<
	TEmbedErrorBoundaryProps,
	TEmbedErrorBoundaryState
> {
	override state: TEmbedErrorBoundaryState = { error: null, source: this.props.source };

	static getDerivedStateFromError(error: unknown): Partial<TEmbedErrorBoundaryState> {
		return { error: errorMessage(error) };
	}

	static getDerivedStateFromProps(
		props: TEmbedErrorBoundaryProps,
		state: TEmbedErrorBoundaryState
	): TEmbedErrorBoundaryState | null {
		// An edit to the block tries again
		return props.source === state.source ? null : { error: null, source: props.source };
	}

	override componentDidCatch(error: unknown): void {
		console.error(error);
	}

	override render(): React.ReactNode {
		if (this.state.error != null) {
			return (
				<p role="alert" className="text-muted-foreground-1 flex h-9 items-center gap-1.5 text-sm">
					<DatabaseIcon className="text-icon-muted size-(--icon-sm) shrink-0" />
					Couldn't show this view: {this.state.error}
				</p>
			);
		}
		return this.props.children;
	}
}

interface TEmbedErrorBoundaryProps {
	source: string;
	children: React.ReactNode;
}

interface TEmbedErrorBoundaryState {
	error: string | null;
	source: string;
}

/**
 * A new database view's choices, like Notion's `/database` panel: a new database, shown in the page or as a page of
 * its own and named for what is typed, or one of the workspace's databases. A view whose database is gone says so
 * and offers the same.
 */
const DatabasePicker: React.FC<TDatabasePickerProps> = (props) => {
	const { folders, missing, isLoading, readOnly, isSelected, onPick, onCreate, onRemove } = props;
	const [query, setQuery] = React.useState('');
	if (isLoading && missing != null) {
		return (
			<p className="text-muted-foreground-2 flex h-9 animate-pulse items-center gap-1.5 text-sm">
				<DatabaseIcon className="text-icon-muted size-(--icon-sm) shrink-0" />
				{missing}
			</p>
		);
	}
	const typed = query.trim();
	const named = typed === '' ? '' : ` “${typed}”`;
	const needle = foldText(typed);
	const items: TSearchListItem<string>[] = [
		{
			value: NEW_INLINE,
			label: `New database${named}`,
			content: (
				<>
					<PlusIcon />
					{`New database${named}`}
				</>
			)
		},
		{
			value: NEW_PAGE,
			label: `New full-page database${named}`,
			content: (
				<>
					<FileTextIcon />
					{`New full-page database${named}`}
				</>
			)
		},
		...folders
			.filter((folder) => needle === '' || rankMatch(folder, needle) != null)
			.map((folder) => ({
				value: folder,
				label: folder,
				group: 'Link to a database',
				content: (
					<>
						<DatabaseIcon />
						{folder}
					</>
				)
			}))
	];
	return (
		<section
			aria-label="Linked view of database"
			className={cn(
				'border-border-2 bg-secondary/40 rounded-lg border-[0.5px] p-1',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			<div className="flex h-8 items-center gap-1.5 px-2">
				<DatabaseIcon className="text-icon-muted size-(--icon-sm)" />
				<p className="text-muted-foreground-1 flex-1 text-sm">
					{missing == null ? 'New database' : `No database named “${missing}”`}
				</p>
				{readOnly ? null : (
					<IconButton label="Remove view" size="xs" onClick={onRemove}>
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
						if (value === NEW_INLINE || value === NEW_PAGE) {
							onCreate(value === NEW_PAGE, typed);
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

// The picker's rows that make a database rather than pick one; no folder's path starts with a NUL
const NEW_INLINE = '\u0000inline';
const NEW_PAGE = '\u0000page';

interface TDatabasePickerProps {
	folders: string[];
	missing: string | null;
	isLoading: boolean;
	readOnly: boolean;
	isSelected: boolean;
	onPick: (folder: string) => void;
	/** Makes a database named `title`, shown in the page or opened as a page of its own */
	onCreate: (isPage: boolean, title: string) => void;
	onRemove: () => void;
}
