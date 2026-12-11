import { useEventCallback } from 'feature-react/state';
import React from 'react';
import {
	ArrowUpRightIcon,
	DatabaseIcon,
	ErrorBoundary,
	IconButton,
	PlusIcon,
	Popover,
	PopoverContent,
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
import { cn } from '@/lib';
import { PLACE_ICONS } from '@/ui';
import type { TLineEditorHandle } from '../../editor';
import { LineText, TitleField } from '../../links';
import {
	opensPage,
	openTargetOf,
	PageIcon,
	usePageIcon,
	useWorkspace,
	useWrittenTitle,
	type TOpenPress
} from '../../workspace';
import {
	databaseChoices,
	DEFAULT_VIEW,
	freeName,
	type TDatabaseChoice,
	type TView
} from '../database';
import { DatabaseContent } from '../DatabaseContent';
import { openFilterChip, openFilters, useChipBar } from '../filters/FilterBar';
import { layoutOf } from '../layouts';
import type { TDatabaseControls, TViews } from '../properties/PropertyMenu';
import { databaseItem, isNamed } from '../properties/RelatedTo';
import { NewRowButton } from '../rows/NewRowButton';
import { useViewRows } from '../rows/use-view-rows';
import {
	useDatabaseFolders,
	useDatabaseSchema,
	useDatabaseSchemas,
	VIEW_BLOCK_ROWS
} from '../use-database';
import { showView } from './shown-view';
import { useSavedViews, viewPatch, type TSavedViews } from './use-views';
import { useViewBlocks, type TViewBlockSpec, type TViewBlockTab } from './view-block';
import { inLayout, useShownViews, viewRequest } from './view-query';
import { LayoutIcon, ViewBar } from './ViewBar';

/**
 * A database inside a page, from a ` ```kioku.view ` block: the database's name as a heading, which renames it, then
 * the same toolbar and header menus as the database's page, the rows and a new row at the end. As in Notion a block is
 * one of two kinds. One naming its database alone is the database itself, its tabs the saved views; one with `tabs:` is
 * a linked view, whose list of views is its own, marked by the ↗ in its title. What is set over a view is written back
 * into the block. A view that fails to show says why in its place, and the rest of the page stays.
 */
export const ViewBlockView: React.FC<TViewBlockViewProps> = (props) => (
	// An edit to the block tries again
	<ErrorBoundary retryKey={props.source} fallback={viewFailed}>
		<ViewBlockContent {...props} />
	</ErrorBoundary>
);

// What a block shows before Rust first reads it
const UNREAD: TViewBlockSpec = {
	database: null,
	view: null,
	own: {},
	problems: []
};

// The tab of every row without a saved view's settings, shown when no saved view shows every row
const ALL_LABEL = 'All';

/** The first of a database's saved views that shows every row, filtering none out, in the layout `type` where given */
function allRowsOf(views: readonly TView[], type: TViewBlockSpec['own']['type']): TView | null {
	return (
		views.find(
			(v) => !v.filters.length && !v.groups?.length && (type == null || layoutOf(v).type === type)
		) ?? null
	);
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
	actionsRef?: React.RefObject<((id: string, press?: TOpenPress) => boolean) | null>;
}

const ViewBlockContent: React.FC<TViewBlockViewProps> = (props) => {
	const { source, thisPath, readOnly, isSelected = false, onRemove, actionsRef } = props;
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
		actionsRef.current = (id, press) => {
			if (folder == null) {
				return false;
			}
			if (id === 'open-page') {
				workspace.tabs.open(folder, openTargetOf(press));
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
	const database = useDatabaseSchema(folder ?? '');
	const schema = folder == null ? null : (database.schema ?? schemas.get(folder) ?? null);
	const savedViews = useSavedViews(folder ?? '', schema, database.edit);
	const { views } = savedViews;
	// A block without `view:` shows every row, as the database's first view that filters nothing does. That view
	// stands for it, so the tabs never show an All beside a Table that shows the same, as Notion's never do.
	// A block that changes the layout, such as a board of a database whose first view is a table, keeps its All
	const ownType = spec.own.type;
	const allRows = React.useMemo(() => allRowsOf(views, ownType), [views, ownType]);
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
	// Just linked to a database, whose saved views it offers a copy of
	const [isPickingView, setIsPickingView] = React.useState(false);
	const sectionRef = React.useRef<HTMLElement>(null);
	const stopNaming = React.useCallback(() => setIsNaming(false), []);
	// Its database is on screen while it shows, so ⌘Z here takes back changes made to it; not in a tab kept hidden
	useWhileShown(
		() => (folder != null ? workspace.places.showDatabase(folder) : undefined),
		[workspace, folder]
	);

	const change = useBlockChange(props, tabs == null ? null : tabIndex);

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
				// Settings that name no database yet, as the / menu's Linked view of database starts with
				isLinking={source.trim() !== ''}
				isLoading={!schemas.size || named == null}
				readOnly={readOnly}
				isSelected={isSelected}
				onPick={(picked) => {
					// One whose database is gone stays the kind it is
					if (spec.database != null || tabs != null) {
						change({ database: picked });
						return;
					}
					change({ database: picked, tabs: { kind: 'add', name: NEW_TAB } });
					setIsPickingView(true);
				}}
				onCreate={create}
				onRemove={onRemove}
			/>
		);
	}

	const saved =
		shownSpec.view == null ? null : (views.find((v) => v.name === shownSpec.view) ?? null);
	const viewLabel = tab?.name ?? saved?.name ?? ALL_LABEL;
	const title = workspace.tree.pageTitle(folder);
	// The editors change this block only: its own filters, and the rest replacing the view's
	const { groups: _viewGroups, ...composed } = view;
	const local: TView = {
		...composed,
		name: viewLabel,
		filters: spec.own.filters ?? [],
		...(spec.own.groups != null ? { groups: spec.own.groups } : {})
	};
	// A linked view shows its own views. A block that is its database shows the saved views, after All when none of
	// them shows every row.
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
		flush: () => Promise.resolve(),
		updateView: (update) =>
			change({ patch: viewPatch(local, update(local)), over: saved?.name ?? null }),
		saved:
			saved == null
				? undefined
				: {
						view: saved,
						database: title,
						open: (target) => {
							showView(workspace.root, folder, saved.name);
							workspace.tabs.open(folder, target);
						}
					},
		columns: shownView?.columns ?? [],
		inLayout: (next, layout) => inLayout(folder, schema, next, layout.type),
		...(tabs != null
			? linkedViews({ tabs, shown: tabIndex, change, selectTab })
			: databaseViews({ saved: savedViews, tabViews, shown: saved?.name ?? null, spec, change })),
		isEveryRow: tabs == null && saved == null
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
				editSchema: database.editSchema,
				reload: database.reload,
				openFilter: (property) => openFilterChip(localViews, chips, property, rows.properties),
				editFilters: () => openFilters(localViews, chips)
			};

	return (
		<section
			ref={sectionRef}
			aria-label={`${title} · ${viewLabel}`}
			className={cn('rounded transition-shadow', isSelected && 'ring-primary/40 ring-2')}
		>
			{/* The same toolbar as the database's page, compact, so a view reads the same wherever it shows */}
			{readOnly ? (
				<>
					{isTitleHidden ? null : (
						<ViewBlockTitle
							folder={folder}
							isLinked={tabs != null}
							readOnly
							isNaming={false}
							onNamed={stopNaming}
						/>
					)}
					<header
						className={cn(
							'flex h-(--h-view-bar-compact) items-center gap-1',
							!layoutOf(view).hasTopLine && 'border-separator border-b-[0.5px]'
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
					isCompact
					title={
						isTitleHidden ? undefined : (
							<ViewBlockTitle
								folder={folder}
								isLinked={tabs != null}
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
						<IconButton
							label={`Open ${title}`}
							{...opensPage((target) => workspace.tabs.open(folder, target))}
						>
							<PLACE_ICONS.full_page />
						</IconButton>
					}
					trailing={(isNarrow) => (
						// In a narrow column New is its "+"
						<NewRowButton
							folder={folder}
							schema={schema}
							variant={isNarrow ? 'icon' : 'split'}
							onNew={(template) => rows.held.addRow({ template, isOpened: true })}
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
				problems={spec.problems}
				isInPage
				controls={controls}
				views={readOnly ? null : localViews}
			/>
			{isPickingView && tabs != null && schema.views.length > 0 ? (
				<NewViewPicker
					database={title}
					views={schema.views}
					anchor={() => sectionRef.current?.querySelector('h3') ?? sectionRef.current}
					onPick={(picked) => {
						const { name: _name, ...patch } = viewPatch(DEFAULT_VIEW, picked);
						change({ tabs: { kind: 'rename', name: picked.name }, patch });
					}}
					onClose={() => setIsPickingView(false)}
				/>
			) : null}
		</section>
	);
};

/**
 * The database's title over its view, a heading as Notion's linked view has, typed as on the database's own page. One
 * just made here takes the caret.
 */
const ViewBlockTitle: React.FC<TViewBlockTitleProps> = (props) => {
	const { folder, isLinked, readOnly, isNaming, onNamed } = props;
	const workspace = useWorkspace();
	const hasIcon = usePageIcon(folder) != null;
	const editorRef = React.useRef<TLineEditorHandle>(null);
	const line = useWrittenTitle(folder);
	const title = workspace.tree.titleOf(folder);

	React.useEffect(() => {
		if (isNaming && editorRef.current != null) {
			editorRef.current.focusEnd();
			onNamed();
		}
	}, [isNaming, onNamed]);

	const shown = title === '' ? 'New database' : title;
	return (
		<div className="flex h-(--h-view-bar) min-w-0 items-center gap-1.5 pl-0.5 text-(length:--content-h2)">
			{/* Only its own icon, as Notion's: without one the name starts at the text's edge, or at a linked view's ↗ */}
			{hasIcon ? (
				<span className="relative flex shrink-0">
					<PageIcon path={folder} size="inline" />
					{isLinked ? <LinkedMark className={ON_ICON} /> : null}
				</span>
			) : isLinked ? (
				<LinkedMark className="text-subtle size-(--icon-inline)" />
			) : null}
			{readOnly ? (
				<h3 className={cn(VIEW_BLOCK_TITLE, 'truncate')}>
					{title === '' ? shown : <LineText line={line} path={folder} linkOpens="click" />}
				</h3>
			) : (
				// As wide as its name, or its placeholder while it has none, with the + for a view after it
				<h3 aria-label={shown} className="min-w-0 has-[.is-empty]:min-w-[8em]">
					<TitleField
						line={line}
						path={folder}
						placeholder="New database"
						label="Database title"
						className={cn(VIEW_BLOCK_TITLE, 'kioku-line-single')}
						handleRef={editorRef}
					/>
				</h3>
			)}
		</div>
	);
};

/** Notion's ↗ that tells a linked view from the database itself */
const LinkedMark: React.FC<{ className?: string }> = (props) => (
	<ArrowUpRightIcon
		role="img"
		aria-label="Linked view"
		aria-hidden={false}
		className={cn('shrink-0', props.className)}
	/>
);

// On the icon's lower right corner, on a plate that cuts it out of the icon
const ON_ICON =
	'bg-base-200 text-base-content absolute -right-1 -bottom-0.5 size-[0.6em] rounded-(--radius-inner) stroke-3';

interface TViewBlockTitleProps {
	folder: string;
	/** It is a linked view rather than the database itself, which the ↗ says */
	isLinked: boolean;
	readOnly: boolean;
	/** Focuses the name, for a database just made */
	isNaming: boolean;
	onNamed: () => void;
}

// Notion's linked view's title: the page's second heading's look
const VIEW_BLOCK_TITLE =
	'text-base-content placeholder:text-faint bg-transparent leading-[1.3] font-semibold outline-none';

/** The folder a block's `database:` names, from `useDatabaseFolders`' answer */
function folderOf(
	database: string | null | undefined,
	named: ReadonlyMap<string, string | null> | null
): string | null {
	return database == null ? null : (named?.get(database) ?? null);
}

/**
 * Changes a block, or its view at `tab` unless another is given: Rust writes each change into the block's YAML, one
 * after another, each into the text the last one left
 */
function useBlockChange(
	block: Pick<TViewBlockViewProps, 'source' | 'onSourceChange' | 'writeChange'>,
	shownTab: number | null
): (change: ViewBlockChange, tab?: number | null) => void {
	const { source, onSourceChange, writeChange } = block;
	const workspace = useWorkspace();
	const sourceRef = React.useRef(source);
	const writingRef = React.useRef<Promise<void>>(Promise.resolve());
	React.useEffect(() => {
		sourceRef.current = source;
	}, [source]);
	return useEventCallback((change, tab = shownTab) => {
		writingRef.current = writingRef.current
			.then(async () => {
				if (writeChange != null) {
					await writeChange(tab, change);
					return;
				}
				const written = await commands.withViewBlock(
					workspace.root,
					sourceRef.current,
					tab,
					change
				);
				sourceRef.current = written;
				onSourceChange(written);
			})
			.catch((error: unknown) => tellError("Couldn't change the view", error));
	});
}

/** What picks and changes the views of a block that is its database: the saved ones, of which `tabViews` are the tabs */
function databaseViews(of: {
	saved: TSavedViews;
	tabViews: readonly TView[];
	/** The saved view shown */
	shown: string | null;
	spec: TViewBlockSpec;
	change: (change: ViewBlockChange) => void;
}): TViewEdits {
	const { saved, tabViews, shown, spec, change } = of;
	const { views } = saved;
	const at = (index: number): number => views.findIndex((v) => v.name === tabViews[index]?.name);
	// All, or the view that stands for it, is the block without `view:`
	const show = (name: string, among = views): void => {
		const all = allRowsOf(among, spec.own.type)?.name ?? ALL_LABEL;
		change({ view: name === all ? null : name });
	};
	// Once database.yaml has the view, which the block's is read from
	const showWritten = (name: string): void => void saved.flush().then(() => change({ view: name }));
	return {
		select: show,
		addView: (base, like) => {
			// A copy is of the saved view, without what the block sets over it
			const copied = views.find((v) => v.name === like);
			const added = copied != null && base != null ? { ...copied, name: base.name } : base;
			const name = saved.add(added, copied?.name);
			showWritten(name);
			return name;
		},
		renameView: (index, name) => {
			const before = views[at(index)]?.name;
			const renamed = saved.rename(at(index), name);
			// The block names it, or is about to, as one just added
			if (renamed != null && (before === spec.view || before !== shown)) {
				showWritten(renamed);
			}
		},
		removeView: (index) => {
			const removed = views[at(index)];
			const next = saved.remove(at(index));
			if (next != null && removed?.name === shown) {
				show(
					next.name,
					views.filter((v) => v !== removed)
				);
			}
		}
	};
}

/** What picks and changes the views of a linked view, its `tabs`, of which the one at `shown` shows */
function linkedViews(of: {
	tabs: readonly TViewBlockTab[];
	shown: number;
	change: (change: ViewBlockChange, tab?: number) => void;
	/** Shows the one at `index` of those named `names` once they are written */
	selectTab: (index: number, names?: readonly string[]) => void;
}): TViewEdits {
	const { tabs, shown, change, selectTab } = of;
	const names = tabs.map((t) => t.name);
	return {
		select: (name) => selectTab(Math.max(0, names.indexOf(name))),
		addView: (base, like) => {
			const name = freeName(names, base?.name ?? NEW_TAB);
			if (like != null) {
				change({ tabs: { kind: 'duplicate', name } }, shown);
			} else {
				const { name: _name, ...patch } = viewPatch(DEFAULT_VIEW, base ?? DEFAULT_VIEW);
				const database = tabs[shown]?.view.database;
				change({ tabs: { kind: 'add', name }, patch, ...(database != null && { database }) });
			}
			selectTab(tabs.length, [...names, name]);
			return name;
		},
		renameView: (index, name) => {
			const trimmed = name.trim();
			if (trimmed === '' || trimmed === names[index]) {
				return;
			}
			const unique = freeName(names, trimmed);
			change({ tabs: { kind: 'rename', name: unique } }, index);
			selectTab(shown, names.with(index, unique));
		},
		removeView: (index) => {
			if (tabs.length <= 1) {
				return;
			}
			change({ tabs: { kind: 'remove' } }, index);
			selectTab(
				Math.min(index, tabs.length - 2),
				names.filter((_name, i) => i !== index)
			);
		}
	};
}

type TViewEdits = Pick<TViews, 'select' | 'addView' | 'renameView' | 'removeView'>;

// A new linked view's first view, Notion's plain table
const NEW_TAB = 'Table';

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
): [number, (index: number, names?: readonly string[]) => void] {
	const workspace = useWorkspace();
	const keyOf = (names: readonly string[]): string =>
		`${workspace.root}:${pagePath}:${names.join('\u0000')}`;
	const key = tabs == null ? null : keyOf(tabs.map((t) => t.name));
	const readTab = (): number => (key == null ? 0 : SHOWN_TAB.at(key).read());
	const [shown, setShown] = React.useState(() => ({ key, index: readTab() }));
	const index = shown.key === key ? shown.index : readTab();
	const count = tabs?.length ?? 0;
	// `names` are the tabs' once a change of them is written, which the tab is remembered by
	const select = (next: number, names?: readonly string[]): void => {
		const at = names == null ? key : keyOf(names);
		if (at != null) {
			SHOWN_TAB.at(at).write(next);
		}
		setShown({ key: at, index: next });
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

function viewFailed(message: string): React.ReactNode {
	return (
		<p
			role="alert"
			className="text-muted flex h-(--h-view-bar-compact) items-center gap-1.5 text-sm"
		>
			<DatabaseIcon className="text-faint size-icon-sm shrink-0" />
			Couldn't show this view: {message}
		</p>
	);
}

/**
 * Notion's New view, offered as a block is linked to a database: a plain table, which it shows already, or one like a
 * view of the database, copied into the block rather than connected to it. Escape or a click away keeps the table.
 */
const NewViewPicker: React.FC<TNewViewPickerProps> = (props) => {
	const { database, views, anchor, onPick, onClose } = props;
	const [query, setQuery] = React.useState('');
	const items: TSearchListItem<string>[] = [
		{
			value: NEW_VIEW,
			label: 'New table view',
			content: (
				<>
					<PlusIcon />
					New table view
				</>
			)
		},
		...views.map((view): TSearchListItem<string> => {
			return {
				value: view.name,
				label: view.name,
				group: `Views on ${database}`,
				content: (
					<>
						<LayoutIcon view={view} />
						<span className="truncate">{view.name}</span>
					</>
				)
			};
		})
	];
	return (
		<Popover open opener={null} onOpenChange={(isOpen) => !isOpen && onClose()}>
			<PopoverContent
				anchor={anchor}
				aria-label="New view"
				className="flex w-(--w-menu) flex-col p-0"
			>
				<SearchList
					className="max-h-64"
					items={items}
					query={query}
					onQueryChange={setQuery}
					onSelect={(value) => {
						const picked = views.find((v) => v.name === value);
						if (picked != null) {
							onPick(picked);
						}
						onClose();
					}}
					placeholder="Search for a view…"
					emptyText="No views"
				/>
			</PopoverContent>
		</Popover>
	);
};

// The picker's row that keeps the plain table; no view's name starts with a NUL
const NEW_VIEW = '\u0000new-view';

interface TNewViewPickerProps {
	/** The database's title */
	database: string;
	views: readonly TView[];
	/** What it opens under, the block's title */
	anchor: () => Element | null;
	/** A view of the database to copy */
	onPick: (view: TView) => void;
	onClose: () => void;
}

/**
 * A new database view's choices, like Notion's `/database` panel: a new database, or one of the workspace's
 * databases. Databases that match what is typed come before a new one named for it, as do all of them for a linked
 * view. A view whose database is gone says so and offers the same.
 */
const DatabasePicker: React.FC<TDatabasePickerProps> = (props) => {
	const { choices, missing, isLinking, isLoading, readOnly, isSelected } = props;
	const { onPick, onCreate, onRemove } = props;
	const [query, setQuery] = React.useState('');
	if (isLoading && missing != null) {
		return (
			<p className="text-subtle flex h-(--h-view-bar-compact) animate-pulse items-center gap-1.5 text-sm">
				<DatabaseIcon className="text-faint size-icon-sm shrink-0" />
				{missing}
			</p>
		);
	}
	const typed = query.trim();
	const named = typed === '' ? '' : ` “${typed}”`;
	const making: TSearchListItem<string> = {
		value: NEW_DATABASE,
		label: `New database${named}`,
		content: (
			<>
				<PlusIcon />
				{`New database${named}`}
			</>
		)
	};
	const linking = choices
		.filter((c) => isNamed(c, query))
		.map((c): TSearchListItem<string> => ({ ...databaseItem(c), group: 'Link to a database' }));
	const isLinkFirst = isLinking || typed !== '';
	const items = isLinkFirst ? [...linking, making] : [making, ...linking];
	return (
		<section
			aria-label="View block"
			className={cn(
				'border-separator bg-fill-subtle rounded-(--radius-card) border-[0.5px] p-1',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			<div className="flex h-(--row-h) items-center gap-1.5 px-2">
				<DatabaseIcon className="text-faint size-icon-sm" />
				<p className="text-muted flex-1 text-sm">
					{missing != null
						? `No database named “${missing}”`
						: isLinking
							? 'Linked view of database'
							: 'New database'}
				</p>
				{readOnly ? null : (
					<IconButton label="Delete" onClick={onRemove}>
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
					placeholder={isLinking ? 'Search for a database…' : 'Name a new database, or search…'}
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
	/** A linked view, which offers the databases there are before a new one */
	isLinking: boolean;
	isLoading: boolean;
	readOnly: boolean;
	isSelected: boolean;
	onPick: (folder: string) => void;
	/** Makes a database named `title` to show in the page */
	onCreate: (title: string) => void;
	onRemove: () => void;
}
