import { useCompute, useEventCallback } from 'feature-react/state';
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
	Tab,
	Tooltip,
	Trash2Icon,
	tryOrTell,
	type TSearchListItem
} from '@/components';
import { commands, type ViewBlockEdit } from '@/environment';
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
	DEFAULT_VIEW,
	freeName,
	viewProblems,
	type TDatabaseChoice,
	type TDatabaseSchema,
	type TView
} from '../database';
import { DatabaseContent } from '../DatabaseContent';
import { openFilterChip, openFilters, useChipBar } from '../filters/FilterBar';
import type { TDatabaseControls, TLinkedViews, TViews } from '../properties/PropertyMenu';
import { databaseItem, isNamed, workspaceDatabases } from '../properties/RelatedTo';
import { NewRowButton } from '../rows/NewRowButton';
import { useViewRows } from '../rows/use-view-rows';
import {
	useDatabaseFolders,
	useDatabaseSchema,
	useDatabaseSchemas,
	VIEW_BLOCK_ROWS,
	type TDatabaseSchemaState
} from '../use-database';
import { useDatabaseViews, useLinkedViews, type TViewsState } from './use-views';
import { useViewBlock, type TViewBlock } from './view-block';
import { inLayout, useShownView, viewRequest } from './view-query';
import { LayoutIcon, ViewBar } from './ViewBar';

/**
 * A database inside a page, from a ` ```kioku.view ` block: the database's name as a heading, which renames it, then
 * the same toolbar and header menus as the database's page, the rows and a new row at the end. As in Notion a block is
 * one of two things. An inline database is the database itself, with its own views, which a change here changes; a
 * linked view has views of its own, written in the block, and is marked by the ↗ in its title. A view that fails to
 * show says why in its place, and the rest of the page stays.
 */
export const ViewBlockView: React.FC<TViewBlockViewProps> = (props) => (
	// An edit to the block tries again
	<ErrorBoundary retryKey={props.source} fallback={viewFailed}>
		<ViewBlockContent {...props} />
	</ErrorBoundary>
);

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
	 * Makes an edit of the block where it is kept, as an embed showing it makes it in its original; left out, the edit
	 * is made in `source`
	 */
	writeEdit?: (edit: ViewBlockEdit) => Promise<void>;
	/** Where the view puts how it runs its block menu's Open as page and Open in side peek */
	actionsRef?: React.RefObject<((id: string, press?: TOpenPress) => boolean) | null>;
}

const ViewBlockContent: React.FC<TViewBlockViewProps> = (props) => {
	const { source } = props;
	const schemas = useDatabaseSchemas();
	const { block, show } = useViewBlock(source, schemas);
	const edit = useBlockEdit(props, show);
	// What was just done here, which the block's next state goes on from
	const [started, setStarted] = React.useState<TStarted | null>(null);
	if (block == null) {
		return null;
	}
	const of = { ...props, schemas, edit, started, onStarted: setStarted };
	return block.kind === 'database' ? (
		<InlineDatabase {...of} block={block} />
	) : (
		<LinkedView {...of} block={block} />
	);
};

/** A database just made here, whose name takes the caret, or a view just added, which may copy one of its database's */
type TStarted = { kind: 'naming' } | { kind: 'copying'; view: string };

interface TBlockProps<GBlock extends TViewBlock> extends TViewBlockViewProps {
	block: GBlock;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	/** Makes an edit of the block, resolving once the block shows it */
	edit: (edit: ViewBlockEdit) => Promise<void>;
	started: TStarted | null;
	onStarted: (started: TStarted | null) => void;
}

/** The database itself in the page, with its own views */
const InlineDatabase: React.FC<TBlockProps<Extract<TViewBlock, { kind: 'database' }>>> = (
	props
) => {
	const { block, schemas, onStarted } = props;
	const { database } = block;
	const workspace = useWorkspace();
	const { folder, schema, read, isLoading } = useBlockDatabase(database, schemas);
	const state = useDatabaseViews(folder ?? '', schema?.views ?? null, read.edit);
	const isShown = schema != null;
	// One just made from Database - Inline takes the caret in its title as it shows
	React.useEffect(() => {
		if (folder != null && isShown && workspace.maker.takeNaming(folder)) {
			onStarted({ kind: 'naming' });
		}
	}, [folder, isShown, workspace, onStarted]);

	if (folder == null || schema == null) {
		// One just made here shows once it is read, with nothing in between, see `DatabaseBlock`
		if (isLoading && workspace.maker.isNaming(database)) {
			return null;
		}
		return <MissingDatabase {...props} database={database} isLoading={isLoading} />;
	}
	return (
		<DatabaseBlock
			{...props}
			folder={folder}
			schema={schema}
			database={read}
			state={state}
			problems={[
				...viewProblems(schema.diagnostics, state.view.name),
				...viewProblems(block.diagnostics, '')
			]}
		/>
	);
};

/** Views kept in the block, each of a database it names */
const LinkedView: React.FC<TBlockProps<Extract<TViewBlock, { kind: 'views' }>>> = (props) => {
	const { block, schemas, thisPath, edit, readOnly, started, onStarted } = props;
	const workspace = useWorkspace();
	const state = useLinkedViews(thisPath, block.views, edit);
	const { view } = state;
	const database = block.views.length === 0 ? null : (view.database ?? null);
	const { folder, schema, read, isLoading } = useBlockDatabase(database, schemas);
	const sectionRef = React.useRef<HTMLElement>(null);
	const [isAddingOther, setIsAddingOther] = React.useState(false);
	const anchor = (): Element | null =>
		sectionRef.current?.querySelector('h3') ?? sectionRef.current;

	if (folder == null || schema == null) {
		return (
			<MissingDatabase
				{...props}
				database={database}
				isLoading={isLoading}
				state={block.views.length === 0 ? undefined : state}
			/>
		);
	}
	const title = workspace.tree.pageTitle(folder);
	const own: TViewsState = {
		...state,
		// Of the shown view's database
		addView: (base, like) =>
			state.addView({ ...(base ?? { ...DEFAULT_VIEW, name: NEW_VIEW_NAME }), database }, like)
	};
	const onPickOther = (other: string): void => {
		setIsAddingOther(false);
		const name = state.addView({
			...DEFAULT_VIEW,
			name: workspace.tree.pageTitle(other),
			database: other
		});
		onStarted({ kind: 'copying', view: name });
	};
	const onPickCopy = (picked: TView): void => {
		const others = state.views.filter((v) => v.name !== view.name);
		const name = freeName(
			others.map((v) => v.name),
			picked.name
		);
		state.updateView((v) => ({ ...picked, name, database: v.database }));
		state.select(name);
	};
	const isCopying = started?.kind === 'copying' && started.view === view.name;
	return (
		<>
			<DatabaseBlock
				{...props}
				sectionRef={sectionRef}
				folder={folder}
				schema={schema}
				database={read}
				state={own}
				linked={{ database: title, saved: schema.views, addOther: () => setIsAddingOther(true) }}
				problems={[
					...viewProblems(
						schema.diagnostics.filter((d) => d.view == null),
						''
					),
					...viewProblems(block.diagnostics, view.name)
				]}
			/>
			{isAddingOther && !readOnly ? (
				<OtherDatabasePicker
					choices={workspaceDatabases(schemas.keys(), workspace)}
					anchor={anchor}
					onPick={onPickOther}
					onClose={() => setIsAddingOther(false)}
				/>
			) : null}
			{isCopying && schema.views.length > 0 ? (
				<NewViewPicker
					database={title}
					views={schema.views}
					anchor={anchor}
					onPick={onPickCopy}
					onClose={() => onStarted(null)}
				/>
			) : null}
		</>
	);
};

/** A block's database, named over the shown view's toolbar and rows */
const DatabaseBlock: React.FC<TDatabaseBlockProps> = (props) => {
	const { block, thisPath, readOnly, isSelected = false, actionsRef } = props;
	const { folder, schema, schemas, database, state, linked, problems, sectionRef } = props;
	const { edit, started, onStarted } = props;
	const workspace = useWorkspace();
	const { view } = state;
	const { isTitleHidden } = block;
	// Not saved in the view, as in Notion
	const [search, setSearch] = React.useState('');
	const request = React.useMemo(
		() => viewRequest(folder, schema, { kind: 'shown', view }, thisPath, search),
		[folder, schema, view, thisPath, search]
	);
	const shown = useShownView(request);
	const rows = useViewRows(schema, shown, view.limit ?? VIEW_BLOCK_ROWS);
	const chips = useChipBar(true);
	const onNamed = React.useCallback(() => onStarted(null), [onStarted]);
	// Its database is on screen while it shows, so ⌘Z here takes back changes made to it; not in a tab kept hidden
	useWhileShown(() => workspace.places.showDatabase(folder), [workspace, folder]);
	// The block menu's Open as page and Open in side peek open the database, as Notion's linked view's do
	React.useEffect(() => {
		if (actionsRef == null) {
			return;
		}
		actionsRef.current = (id, press) => {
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

	const title = workspace.tree.pageTitle(folder);
	const views: TViews = {
		...state,
		columns: shown?.columns ?? [],
		inLayout: (next, layout) => inLayout(folder, schema, next, layout.type),
		linked
	};
	const { page } = rows;
	const total = page?.total ?? 0;
	const matching = page?.matching ?? 0;
	const count = page == null ? '' : matching === total ? String(total) : `${matching} of ${total}`;
	const countLabel = `${matching} ${matching === 1 ? 'page' : 'pages'}`;
	// The header's menus and widths change the shown view, and its properties change the database
	const controls: TDatabaseControls | null = readOnly
		? null
		: {
				views,
				editSchema: database.editSchema,
				reload: database.reload,
				openFilter: (property) => openFilterChip(views, chips, property, rows.properties),
				editFilters: () => openFilters(views, chips)
			};
	// One just made here shows once its rows are read, with its title taking the caret, rather than a loading line
	// for a moment first
	if (
		(started?.kind === 'naming' || workspace.maker.isNaming(folder)) &&
		(page == null || shown == null)
	) {
		return null;
	}
	const heading = isTitleHidden ? null : (
		<ViewBlockTitle
			folder={folder}
			linkedTo={linked == null ? null : title}
			readOnly={readOnly}
			isNaming={started?.kind === 'naming'}
			onNamed={onNamed}
		/>
	);

	return (
		<section
			ref={sectionRef}
			aria-label={`${title} · ${view.name}`}
			className={cn('rounded transition-shadow', isSelected && 'ring-primary/40 ring-2')}
		>
			{/* The same toolbar as the database's page, compact, so a view reads the same wherever it shows */}
			{readOnly ? (
				<>
					{heading}
					<header
						className={cn(
							'flex h-(--h-view-bar-compact) items-center gap-1',
							!state.layout.hasTopLine && 'border-separator border-b-[0.5px]'
						)}
					>
						<span className="text-muted truncate text-xs">{view.name}</span>
						<span className="flex-1" />
						<span role="status" aria-label={countLabel} className="sr-only">
							{count}
						</span>
					</header>
				</>
			) : (
				<ViewBar
					views={views}
					properties={rows.properties}
					count={count}
					countLabel={countLabel}
					chips={chips}
					search={search}
					onSearch={setSearch}
					isCompact
					title={heading ?? undefined}
					titleSwitch={{
						isShown: !isTitleHidden,
						onChange: (isShown) =>
							void tryOrTell("Couldn't change the view", () => edit({ kind: 'showTitle', isShown }))
					}}
					defaultLimit={VIEW_BLOCK_ROWS}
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
				shown={shown}
				rows={rows}
				thisPath={thisPath}
				search={search}
				onClearSearch={() => setSearch('')}
				problems={problems}
				isInPage
				controls={controls}
				views={readOnly ? null : views}
			/>
		</section>
	);
};

interface TDatabaseBlockProps extends TBlockProps<TViewBlock> {
	folder: string;
	schema: TDatabaseSchema;
	database: ReturnType<typeof useDatabaseSchema>;
	/** The views, the database's or the block's own */
	state: TViewsState;
	/** What a linked view's + offers; left out, the block is the database itself */
	linked?: TLinkedViews;
	problems: readonly string[];
	sectionRef?: React.RefObject<HTMLElement | null>;
}

/**
 * The database's title over its view, a heading as Notion's linked view has, typed as on the database's own page. One
 * just made here takes the caret.
 */
const ViewBlockTitle: React.FC<TViewBlockTitleProps> = (props) => {
	const { folder, linkedTo, readOnly, isNaming, onNamed } = props;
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
					{linkedTo != null ? <LinkedMark database={linkedTo} className={ON_ICON} /> : null}
				</span>
			) : linkedTo != null ? (
				<LinkedMark database={linkedTo} className="text-subtle size-(--icon-inline)" />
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
const LinkedMark: React.FC<{ database: string; className?: string }> = (props) => (
	<Tooltip content={`Linked view of ${props.database}`}>
		<ArrowUpRightIcon
			role="img"
			aria-label={`Linked view of ${props.database}`}
			aria-hidden={false}
			className={cn('shrink-0', props.className)}
		/>
	</Tooltip>
);

// On the icon's lower right corner, on a plate that cuts it out of the icon
const ON_ICON =
	'bg-base-200 text-base-content absolute -right-1 -bottom-0.5 size-[0.6em] rounded-(--radius-inner) stroke-3';

interface TViewBlockTitleProps {
	folder: string;
	/** The database's title, for a linked view of it, which the ↗ says; `null` for the database itself */
	linkedTo: string | null;
	readOnly: boolean;
	/** Focuses the name, for a database just made */
	isNaming: boolean;
	onNamed: () => void;
}

// Notion's linked view's title: the page's second heading's look
const VIEW_BLOCK_TITLE =
	'text-base-content placeholder:text-faint bg-transparent leading-[1.3] font-semibold outline-none';

/**
 * The database a block's `database:` names, by `useDatabaseFolders`' answer, and its schema, read by
 * `useDatabaseSchema`. One the block showed keeps showing while its folder is renamed or moved, from its title or with
 * the page, and while the block's name follows it there and resolves, so it never drops to a loading line or "No
 * database named" in between. `isLoading` while a name or a database it names is still being read.
 */
function useBlockDatabase(
	database: string | null,
	schemas: ReadonlyMap<string, TDatabaseSchema>
): {
	folder: string | null;
	schema: TDatabaseSchema | null;
	read: TDatabaseSchemaState;
	isLoading: boolean;
} {
	const workspace = useWorkspace();
	const named = useDatabaseFolders([database], schemas);
	const answer = database == null ? null : (named?.get(database) ?? null);
	// The database the block showed last, and where its folder is now while it is a database there
	const [shown, setShown] = React.useState<{ folder: string; schema: TDatabaseSchema } | null>(
		null
	);
	// Read as it renders, since a move is followed a moment after the files list it
	useCompute(workspace.tree.$files, (files) => files);
	const isDatabase = (path: string | null): path is string =>
		path != null && workspace.tree.entry(path)?.kind === 'database';
	const isAnswer = isDatabase(answer);
	const moved = shown == null ? null : workspace.paths.latestPathBelow(shown.folder);
	const followed = isDatabase(moved) ? moved : null;
	// While its name is on its way, or names where that folder was or now is, before Rust finds it there
	const isFollowing =
		named == null || (database != null && workspace.paths.latestPathBelow(database) === followed);
	const folder = isAnswer ? answer : isFollowing ? followed : null;
	const read = useDatabaseSchema(folder ?? '');
	const own = folder == null ? null : (read.schema ?? schemas.get(folder) ?? null);
	// What showed, at the folder it moved to, while the schema there is read
	const held = React.useMemo(
		() =>
			shown == null || folder == null || folder !== followed ? null : { ...shown.schema, folder },
		[shown, folder, followed]
	);
	if (own != null && folder != null && folder === answer && shown?.schema !== own) {
		setShown({ folder, schema: own });
	}
	return {
		folder,
		schema: own ?? held,
		read,
		isLoading: named == null || (isAnswer && own == null)
	};
}

/**
 * Edits a block: Rust makes each edit in the block's YAML, one after another, each in the text the last one left, and
 * `show` shows the block with it
 */
function useBlockEdit(
	block: Pick<TViewBlockViewProps, 'source' | 'onSourceChange' | 'writeEdit'>,
	show: (source: string) => Promise<void>
): (edit: ViewBlockEdit) => Promise<void> {
	const { source, onSourceChange, writeEdit } = block;
	const { root } = useWorkspace();
	const sourceRef = React.useRef(source);
	const writingRef = React.useRef<Promise<unknown>>(Promise.resolve());
	React.useEffect(() => {
		sourceRef.current = source;
	}, [source]);
	return useEventCallback((edit) => {
		const writing = writingRef.current.then(async () => {
			const written = await commands.withViewBlock(root, sourceRef.current, edit);
			await writeEdit?.(edit);
			sourceRef.current = written;
			onSourceChange(written);
			await show(written);
		});
		// One refused is told where it was made, and the next is made all the same
		writingRef.current = writing.catch(() => {});
		return writing;
	});
}

// A new linked view's first view, Notion's plain table
const NEW_VIEW_NAME = 'Table';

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
 * Notion's New view, offered as a linked view gets a view of another database: a plain table, which it shows already,
 * or one like a view of the database, copied into the block rather than connected to it. Escape or a click away keeps
 * the table.
 */
const NewViewPicker: React.FC<TNewViewPickerProps> = (props) => {
	const { database, views, anchor, onPick, onClose } = props;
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
		<PickerPopover
			label="New view"
			placeholder="Search for a view…"
			emptyText="No views"
			items={() => items}
			anchor={anchor}
			onPick={(value) => {
				const picked = views.find((v) => v.name === value);
				if (picked != null) {
					onPick(picked);
				}
				onClose();
			}}
			onClose={onClose}
		/>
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

/** The databases a linked view can add a view of */
const OtherDatabasePicker: React.FC<TOtherDatabasePickerProps> = (props) => {
	const { choices, anchor, onPick, onClose } = props;
	return (
		<PickerPopover
			label="View of another database"
			placeholder="Search for a database…"
			emptyText="No databases"
			items={(query) => choices.filter((c) => isNamed(c, query)).map(databaseItem)}
			isFiltered
			anchor={anchor}
			onPick={onPick}
			onClose={onClose}
		/>
	);
};

interface TOtherDatabasePickerProps {
	/** The databases, by title, see `workspaceDatabases` */
	choices: TDatabaseChoice[];
	anchor: () => Element | null;
	onPick: (folder: string) => void;
	onClose: () => void;
}

/** A searchable list under the block's title, open until something is picked or it is clicked away */
const PickerPopover: React.FC<TPickerPopoverProps> = (props) => {
	const { label, placeholder, emptyText, items, isFiltered, anchor, onPick, onClose } = props;
	const [query, setQuery] = React.useState('');
	return (
		<Popover open opener={null} onOpenChange={(isOpen) => !isOpen && onClose()}>
			<PopoverContent anchor={anchor} aria-label={label} className="flex w-(--w-menu) flex-col p-0">
				<SearchList
					className="max-h-64"
					items={items(query)}
					isFiltered={isFiltered}
					query={query}
					onQueryChange={setQuery}
					onSelect={onPick}
					placeholder={placeholder}
					emptyText={emptyText}
				/>
			</PopoverContent>
		</Popover>
	);
};

interface TPickerPopoverProps {
	label: string;
	placeholder: string;
	emptyText: string;
	/** What it lists, by the words typed */
	items: (query: string) => TSearchListItem<string>[];
	/** `items` filters them by the words itself */
	isFiltered?: boolean;
	/** What it opens under, the block's title */
	anchor: () => Element | null;
	onPick: (value: string) => void;
	onClose: () => void;
}

/**
 * A block that shows no database: one just added, which picks one as Notion's `/database` panel does, or one whose
 * shown view's database is gone or not named, which says so and offers the same
 */
const MissingDatabase: React.FC<TMissingDatabaseProps> = (props) => {
	const { block, schemas, source, thisPath, readOnly, isSelected = false } = props;
	const { database, isLoading, state, edit, onStarted, onRemove } = props;
	const workspace = useWorkspace();
	const missing = database ?? null;
	const isLinking = block.kind === 'views' && state == null;
	// Moved a moment ago, with the page it is in, say: the block is on its way to naming it where it is now
	const moved = missing == null ? null : workspace.paths.latestPathBelow(missing);
	const isFollowing =
		moved != null && moved !== missing && workspace.tree.entry(moved)?.kind === 'database';
	if ((isLoading || isFollowing || !schemas.size) && missing != null) {
		return (
			<p className="text-subtle flex h-(--h-view-bar-compact) animate-pulse items-center gap-1.5 text-sm">
				<DatabaseIcon className="text-faint size-icon-sm shrink-0" />
				{missing}
			</p>
		);
	}
	// The shown view's own after the block's
	const problem = viewProblems(block.diagnostics, state?.view.name ?? '').at(-1);
	const show = (folder: string, isNew: boolean): Promise<void> => {
		// A view keeps its settings and takes the database
		if (state != null) {
			return edit({ kind: 'setView', name: state.view.name, patch: { database: folder } });
		}
		// One made here, or in place of an inline database that is gone, is the block itself
		if (isNew || (block.kind === 'database' && missing != null)) {
			return edit({ kind: 'setDatabase', database: folder });
		}
		onStarted({ kind: 'copying', view: NEW_VIEW_NAME });
		return edit({ kind: 'addView', name: NEW_VIEW_NAME, patch: { database: folder } });
	};
	// A new database goes in the page's folder of subpages, as Notion keeps it inside the page
	const create = async (title: string): Promise<void> => {
		const inside = workspace.tree.entry(thisPath)?.companion ?? thisPath;
		await show(await workspace.maker.createDatabase(inside, title, false), true);
		onStarted({ kind: 'naming' });
	};
	return (
		<DatabasePicker
			// By title and icon, as Notion's "Link to a database" lists them
			choices={workspaceDatabases(schemas.keys(), workspace)}
			label={
				missing != null && isLinking === false
					? `No database named “${missing}”`
					: isLinking
						? 'Linked view of database'
						: source.trim() === ''
							? 'New database'
							: (problem ?? 'New database')
			}
			isLinking={isLinking}
			// A block just added takes the caret; one that only lost its database leaves it where it is
			isFocused={isLinking || source.trim() === ''}
			readOnly={readOnly}
			isSelected={isSelected}
			tabs={state != null && state.views.length > 1 ? <ViewPicks state={state} /> : null}
			onPick={(folder) => void tryOrTell("Couldn't show the database", () => show(folder, false))}
			onCreate={(title) => void tryOrTell("Couldn't make the database", () => create(title))}
			onRemove={onRemove}
		/>
	);
};

interface TMissingDatabaseProps extends TBlockProps<TViewBlock> {
	/** What the block or its shown view names */
	database: string | null;
	isLoading: boolean;
	/** A linked view's views, of which the one shown misses its database */
	state?: TViewsState;
}

/** A linked view's views by name, to leave one whose database is gone */
const ViewPicks: React.FC<{ state: TViewsState }> = (props) => {
	const { views, view, select } = props.state;
	return (
		<div className="flex flex-wrap items-center gap-0.5 px-1">
			{views.map((v) => (
				<Tab
					key={v.name}
					variant="text"
					aria-pressed={v.name === view.name}
					onClick={() => select(v.name)}
				>
					<LayoutIcon view={v} />
					<span className="truncate">{v.name}</span>
				</Tab>
			))}
		</div>
	);
};

/**
 * A block's choices of a database, like Notion's `/database` panel: a new database, or one of the workspace's. Databases
 * that match what is typed come before a new one named for it, as do all of them for a linked view.
 */
const DatabasePicker: React.FC<TDatabasePickerProps> = (props) => {
	const { choices, label, isLinking, isFocused, readOnly, isSelected, tabs } = props;
	const { onPick, onCreate, onRemove } = props;
	const [query, setQuery] = React.useState('');
	const typed = query.trim();
	const named = typed === '' ? '' : ` “${typed}”`;
	const newLabel = typed === '' ? 'New empty database' : `New database${named}`;
	const making: TSearchListItem<string> = {
		value: NEW_DATABASE,
		label: newLabel,
		content: (
			<>
				<PlusIcon />
				{newLabel}
			</>
		)
	};
	const linking = choices
		.filter((c) => isNamed(c, query))
		.map((c): TSearchListItem<string> => ({ ...databaseItem(c), group: 'Existing databases' }));
	// As Notion's: a new one first, and the databases that match what is typed before one named for it
	const items = typed !== '' ? [...linking, making] : [making, ...linking];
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
				<p className="text-muted flex-1 text-sm">{label}</p>
				{readOnly ? null : (
					<IconButton label="Delete" onClick={onRemove}>
						<Trash2Icon />
					</IconButton>
				)}
			</div>
			{tabs}
			{readOnly ? null : (
				<SearchList
					className="max-h-64"
					items={items}
					isFiltered
					isFocused={isFocused}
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
	/** The databases to link to, by title, see `workspaceDatabases` */
	choices: TDatabaseChoice[];
	/** What it is for, or why it shows */
	label: string;
	/** A linked view, whose field searches the databases there are rather than naming a new one */
	isLinking: boolean;
	/** Its field takes the caret as it shows */
	isFocused: boolean;
	/** The block's other views to show */
	tabs: React.ReactNode;
	readOnly: boolean;
	isSelected: boolean;
	onPick: (folder: string) => void;
	/** Makes a database named `title` to show in the page */
	onCreate: (title: string) => void;
	onRemove: () => void;
}
