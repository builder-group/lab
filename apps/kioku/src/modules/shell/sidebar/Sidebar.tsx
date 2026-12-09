import { useCompute, useFeatureState, useListener } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	Avatar,
	DROP_LINE,
	EllipsisIcon,
	FileTextIcon,
	FolderIcon,
	FolderOpenIcon,
	GitBranchIcon,
	HistoryIcon,
	IconButton,
	Kbd,
	ListTodoIcon,
	Menu,
	MenuContent,
	MenuFoot,
	MenuFootLink,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuShortcut,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuTrigger,
	PlusIcon,
	PointerMenu,
	ResizeRail,
	Row,
	SearchFieldButton,
	SettingsIcon,
	SidebarSection,
	Spinner,
	Tab,
	Table2Icon,
	TabTrack,
	toasts,
	Tooltip,
	Trash2Icon,
	TreeRow,
	tryOrTell,
	useScrollEdges,
	type TPointerMenuProps
} from '@/components';
import { appConfig, commands, openLink } from '@/environment';
import { useNow } from '@/hooks';
import { cn, VERSION } from '@/lib';
import {
	$shownViews,
	DEFAULT_VIEW,
	layoutOf,
	newRowInTab,
	shownView,
	showView,
	useDatabaseSchemas,
	type TDatabaseSchema,
	type TView
} from '../../database';
import { useReviewItems, VersionsTab } from '../../source-control';
import {
	IconGlyph,
	isPeekClick,
	nodeOf,
	openTargetOf,
	orderName,
	PageIcon,
	pageName,
	parentPath,
	showsMovingBelow,
	usePageIcon,
	useShownTitle,
	useWorkspace,
	type TOpenTarget,
	type TTabMode,
	type TTreeNode,
	type WorkspaceCx
} from '../../workspace';
import { BackupBadge, BranchChip, STATE_DOT } from '../backup/BackupBadge';
import { useSyncView } from '../backup/use-sync-view';
import { pageActions, type TPageAction } from '../page-menu/page-actions';
import { LastEditedFooter } from '../page-menu/PageMenu';
import { SettingsNav } from '../settings/SettingsView';
import { SetupCard } from '../setup/SetupCard';
import { SIDEBAR_WIDTH, type ShellCx } from '../ShellCx';
import { BackgroundWork } from './BackgroundWork';
import { SEARCH_PLACEHOLDERS } from './search-modes';
import { Trash } from './Trash';
import { childrenOf, treeRowProps, useTreeDrag, type TTreeDrag } from './tree-drag';

export const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { shell, recent, onOpen, onSwitch } = props;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.tree.$tree);
	const isOpen = useFeatureState(shell.$isSidebarOpen);
	const width = useFeatureState(shell.$sidebarWidth);
	const isResizing = useFeatureState(shell.$isSidebarResizing);
	const treeRef = React.useRef<HTMLDivElement>(null);
	const footerRef = React.useRef<HTMLElement>(null);
	const treeEdges = useScrollEdges(treeRef, 'y');
	const mode = useFeatureState(workspace.tabs.$mode);
	const settingsSection = useFeatureState(workspace.tabs.$settingsSection);
	const isChangesOpen = useFeatureState(shell.$isChangesOpen);
	const isHistoryOpen = useFeatureState(shell.$isHistoryOpen);
	const isPagesOpen = useFeatureState(shell.$isPagesOpen);
	const changesHeight = useFeatureState(shell.$changesHeight);
	const tabsId = React.useId();

	// Opening a page, from a tab, a link or ⌘K, scrolls its row under Pages into view once its parents expand. Listened
	// to rather than read, so a switch of tabs renders only the rows it marks, not the whole sidebar.
	const revealOpen = (): (() => void) => {
		const frame = requestAnimationFrame(() => {
			treeRef.current
				?.querySelector('[role="tree"][aria-label="Pages"] [data-active]')
				?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		});
		return () => cancelAnimationFrame(frame);
	};
	useListener(workspace.tabs.$path, revealOpen);
	// And once the tree is read, such as at launch
	React.useEffect(revealOpen, [tree]);
	useFeatureState(workspace.versions.$unversionedSince);
	const isVersionOverdue = workspace.versions.isOverdue(useNow(30_000));

	// MARK: - Drag

	const drag = useTreeDrag({
		containerRef: treeRef,
		tree: () => workspace.tree.$tree.get(),
		favorites: () => workspace.tree.$favorites.get(),
		onRest: (key) => shell.setExpanded(key, true),
		onDrop: (item, drop) => {
			const { path } = item.node;
			if (drop.kind === 'favorite') {
				void tryOrTell("Couldn't change Favorites", () =>
					workspace.settings.setFavorite(path, true, drop.before ?? undefined)
				);
				return;
			}
			const shown = childrenOf(workspace.tree.$tree.get(), drop.folder).map(orderName);
			const next = [...drop.others];
			next.splice(drop.index, 0, orderName(item.node));
			const isUnchanged = parentPath(path) === drop.folder && next.join('\n') === shown.join('\n');
			if (isUnchanged) {
				return;
			}
			// The page shows inside a page or folder it went into; a database lists its rows in its views instead
			if (drop.inside != null && !workspace.tree.$databases.get().has(drop.folder)) {
				shell.setExpanded(drop.inside, true);
			}
			// Where it was, for ⌘Z
			const folder = parentPath(path);
			const siblings = childrenOf(workspace.tree.$tree.get(), folder).map(orderName);
			const at = siblings.indexOf(orderName(item.node));
			const from = { folder, others: siblings.filter((_, i) => i !== at), index: at };
			// Dropped onto a page, it goes after the pages that page lists, so the drop changes one line at most
			const to = {
				folder: drop.folder,
				others: drop.others,
				index: drop.inside != null ? null : drop.index
			};
			void tryOrTell("Couldn't move the page", () => workspace.pages.place(path, to, from));
		}
	});
	const { dragging } = drag;
	// A database's views show under it, as Notion's sidebar shows them
	const schemas = useDatabaseSchemas();
	const treeContext: TTreeContext = { shell, drag, schemas };

	return (
		<nav
			aria-label="Sidebar"
			aria-hidden={!isOpen}
			inert={!isOpen}
			style={{ width: isOpen ? width : 0 }}
			// Clipped rather than hidden, so scrolling a row into view never shifts the whole sidebar
			className={cn(
				'density-sidebar relative shrink-0 overflow-clip',
				!isResizing && 'ease-out-quint transition-[width] motion-reduce:transition-none',
				isOpen ? 'duration-base' : 'duration-fast'
			)}
		>
			{/* The content fades and slides as the sidebar closes, and back in a moment after it opens */}
			<div
				style={{ width }}
				className={cn(
					'ease-out-quint flex h-full flex-col transition-[opacity,translate] motion-reduce:translate-x-0 motion-reduce:transition-opacity',
					isOpen
						? 'duration-base translate-x-0 opacity-100 delay-[40ms]'
						: '-translate-x-4 opacity-0 delay-0 duration-[120ms]'
				)}
			>
				{/* One layout in every mode: Notion's search on top, the mode's content, and the bar at the bottom */}
				<div className="flex shrink-0 flex-col px-2.5 pb-2">
					<SearchField mode={mode} onClick={() => shell.$isPaletteOpen.set(true)} />
				</div>

				{/* The pages stay mounted in the other modes, so folders keep their expanded state */}
				<div
					ref={treeRef}
					{...treeEdges}
					role="tabpanel"
					id={`${tabsId}-pages`}
					aria-labelledby={`${tabsId}-pages-tab`}
					hidden={mode !== 'pages'}
					className="scroll-fade-y relative flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-2"
				>
					<OverdueContext value={isVersionOverdue}>
						<TreeContext value={treeContext}>
							<Favorites shell={shell} />
							<SidebarSection
								label="Pages"
								className="mt-1"
								isOpen={isPagesOpen}
								onToggle={(next) => shell.setPagesOpen(next)}
								action={
									<IconButton
										label="New page"
										shortcut="⌘N"
										onClick={() => void workspace.maker.createPage('')}
									>
										<PlusIcon />
									</IconButton>
								}
							/>
							{isPagesOpen ? <PageTree label="Pages" nodes={tree} /> : null}
							{/* The space below the pages takes a page dragged there to the end of the top level */}
							<div data-tree-zone="end" className="min-h-4 flex-1" />
						</TreeContext>
					</OverdueContext>
					{dragging?.drop?.line != null ? (
						<div
							aria-hidden
							className={cn(DROP_LINE, 'absolute right-2 z-10 -translate-y-1/2')}
							style={{ top: dragging.drop.line.top, left: dragging.drop.line.left }}
						/>
					) : null}
				</div>
				{dragging != null
					? createPortal(
							<div
								aria-hidden
								// Below and right of the pointer, so it never covers the line where the page goes; the row as it
								// shows, its icon and title, faded like Notion's
								className="bg-base-100 shadow-card text-base-content pointer-events-none fixed z-(--z-drag) flex h-(--h-sidebar-row) items-center gap-1.5 truncate rounded px-2 text-sm opacity-90"
								style={{
									left: dragging.x + 12,
									top: dragging.y + 10,
									maxWidth: dragging.width
								}}
							>
								<PageIcon
									path={dragging.item.node.path}
									companion={dragging.item.node.companion ?? undefined}
									kind={dragging.item.node.kind}
								/>
								<span className="truncate">{dragging.item.node.title}</span>
							</div>,
							document.body
						)
					: null}
				{mode === 'versions' ? (
					<div
						role="tabpanel"
						id={`${tabsId}-versions`}
						aria-labelledby={`${tabsId}-versions-tab`}
						className="flex min-h-0 flex-1 flex-col"
					>
						<VersionsTab
							isChangesOpen={isChangesOpen}
							onChangesOpenChange={(next) => shell.setChangesOpen(next)}
							isHistoryOpen={isHistoryOpen}
							onHistoryOpenChange={(next) => shell.setHistoryOpen(next)}
							changesHeight={changesHeight}
							onChangesResize={(height, isDone) => shell.resizeChanges(height, isDone)}
							historyBadge={<BackupBadge shell={shell} />}
						/>
					</div>
				) : null}
				{mode === 'settings' ? (
					<div
						role="tabpanel"
						id={`${tabsId}-settings`}
						aria-labelledby={`${tabsId}-settings-tab`}
						className="flex min-h-0 flex-1 flex-col"
					>
						<SettingsNav shell={shell} section={settingsSection} />
					</div>
				) : null}

				{/* The setup row, in Pages only, above the background work and the bottom bar */}
				{mode === 'pages' ? <SetupCard shell={shell} /> : null}
				<BackgroundWork shell={shell} />
				{/* The bottom bar: the workspace, its icon and name, then the modes, the current one filled and named */}
				<footer
					ref={footerRef}
					className="density-bar border-separator flex shrink-0 items-center gap-1 border-t-[0.5px] p-2"
				>
					<WorkspaceMenu shell={shell} recent={recent} onOpen={onOpen} onSwitch={onSwitch} />
					<SidebarTabs id={tabsId} mode={mode} onSelect={(next) => shell.showMode(next)} />
				</footer>
				{/* Opened from the workspace menu and ⌘K, beside the foot as Notion's opens beside its sidebar */}
				<Trash shell={shell} anchor={footerRef} />
			</div>
			{isOpen ? (
				<ResizeRail
					label="Resize sidebar"
					size={width}
					min={SIDEBAR_WIDTH.min}
					max={SIDEBAR_WIDTH.max}
					onResize={(next) => shell.resizeSidebar(next)}
					onResizeEnd={() => shell.saveSidebarWidth()}
					// The sidebar clips what runs past its edge, so the band and its line sit just inside it
					className="right-0 w-2 after:right-0 after:left-auto after:translate-x-0"
				/>
			) : null}
		</nav>
	);
};

interface TSidebarProps {
	shell: ShellCx;
	/** The other workspaces this device remembers, newest first, the list Home shows */
	recent: string[];
	onOpen: (path: string) => void;
	onSwitch: () => void;
}

/**
 * Notion's search at the top of the sidebar: a field-like row with its shortcut, opening ⌘K. It stays in place in every
 * mode and names what the mode searches first, "Search versions" or "Search settings".
 */
const SearchField: React.FC<{ mode: TTabMode; onClick: () => void }> = (props) => {
	const { mode, onClick } = props;
	return (
		<SearchFieldButton
			aria-label="Search"
			onClick={onClick}
			trailing={<Kbd variant="chip">⌘K</Kbd>}
		>
			{SEARCH_PLACEHOLDERS[mode]}
		</SearchFieldButton>
	);
};

const MODES: {
	mode: TTabMode;
	label: string;
	icon: React.FC<{ className?: string }>;
	shortcut?: string;
}[] = [
	{ mode: 'pages', label: 'Pages', icon: FileTextIcon },
	// Notion's version history reads as a clock turning back, clearer than a git branch when shown as an icon alone
	{ mode: 'versions', label: 'Versions', icon: HistoryIcon, shortcut: '⇧⌘G' },
	{ mode: 'settings', label: 'Settings', icon: SettingsIcon, shortcut: '⌘,' }
];

/**
 * The modes in the bottom bar, after the workspace, the library's `Tab` as the page panel's Info and Contents: the
 * current one filled with its icon and name, 28 tall with the sidebar's 18px icons, the others their icon alone, named
 * with their shortcut on hover. The name slides open and closed as the mode changes. The three always show, so the bar
 * never shifts. Versions carries a dot in the color of the page rows' dots while something there needs the person, as
 * VS Code's activity bar badges Source Control. ← and → move between them, as between tabs.
 */
const SidebarTabs: React.FC<TSidebarTabsProps> = (props) => {
	const { id, mode, onSelect } = props;
	const attention = useVersionsAttention();
	const shown = MODES;
	const onKeyDown = (e: React.KeyboardEvent): void => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
			return;
		}
		e.preventDefault();
		const index = shown.findIndex((item) => item.mode === mode);
		const step = e.key === 'ArrowRight' ? 1 : -1;
		const next = shown[(index + step + shown.length) % shown.length]?.mode ?? 'pages';
		onSelect(next);
		document.getElementById(`${id}-${next}-tab`)?.focus();
	};
	return (
		<TabTrack
			role="tablist"
			aria-label="Sidebar tabs"
			className="ml-auto justify-end overflow-hidden"
			onKeyDown={onKeyDown}
		>
			{shown.map((item) => {
				const isSelected = item.mode === mode;
				const dot = item.mode === 'versions' ? attention : null;
				return (
					<Tooltip
						key={item.mode}
						content={dot != null ? `${item.label} · ${dot.label}` : item.label}
						shortcut={item.shortcut}
						side="top"
					>
						<Tab
							role="tab"
							isCurrent={isSelected}
							id={`${id}-${item.mode}-tab`}
							aria-label={item.label}
							aria-selected={isSelected}
							aria-controls={`${id}-${item.mode}`}
							aria-description={dot?.label}
							tabIndex={isSelected ? 0 : -1}
							onClick={() => onSelect(item.mode)}
							className="gap-0 px-2 [--icon-stroke:var(--icon-stroke-row)]"
						>
							<span className="relative flex">
								<item.icon className="size-(--icon-sidebar)" />
								{dot != null ? (
									<span
										data-state={dot.state}
										className={cn(
											'absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2',
											isSelected ? 'ring-fill-raised' : 'ring-transparent',
											STATE_DOT[dot.state]
										)}
									/>
								) : null}
							</span>
							<span
								className={cn(
									'ease-out-quint duration-base grid transition-[grid-template-columns] motion-reduce:transition-none',
									isSelected ? 'grid-cols-[1fr]' : 'grid-cols-[0fr]'
								)}
							>
								<span className="overflow-hidden whitespace-nowrap">
									<span className="pr-0.5 pl-1.5">{item.label}</span>
								</span>
							</span>
						</Tab>
					</Tooltip>
				);
			})}
		</TabTrack>
	);
};

interface TSidebarTabsProps {
	id: string;
	mode: TTabMode;
	onSelect: (mode: TTabMode) => void;
}

/**
 * What waits in Versions, in the page rows' dot colors: a sync that needs the person, or edits not in a version yet,
 * a quiet unsaved dot. `null` while nothing waits.
 */
function useVersionsAttention(): { state: keyof typeof STATE_DOT; label: string } | null {
	const items = useReviewItems();
	const syncView = useSyncView();
	if (syncView?.tone === 'needs') {
		return { state: 'trouble', label: `Backup: ${syncView.label}` };
	}
	if (items.length > 0) {
		return { state: 'yours', label: `${items.length} not in a version yet` };
	}
	return null;
}

/**
 * The workspace's menu at the bottom of the sidebar, Notion's workspace switcher: the workspace's icon and name, the
 * other workspaces opened lately to switch to, the list Home shows as cards, and the few actions on the whole workspace
 * that have no place of their own, Trash and a branch, then the app's version at its foot. Everything set once, the
 * backup, agents, an import and the folder, is in Settings, making a sample is Home's, and closing the workspace, which
 * is rare, the File menu's and ⌘K's. It names the branch only off the main one.
 */
const WorkspaceMenu: React.FC<TWorkspaceMenuProps> = (props) => {
	const { shell, recent, onOpen, onSwitch } = props;
	const workspace = useWorkspace();
	const sync = useFeatureState(workspace.versions.$sync);
	// Named only off the main branch, so the usual case shows nothing about git
	const branch = sync.isDefaultBranch ? null : sync.branch;
	const name = useFeatureState(workspace.tree.$name);
	const [branches, setBranches] = React.useState<string[]>([]);
	// The workspace menu brings the setup row back while it is put away with steps left
	const hasSetupLeft = useCompute(shell.setup.$state, (state) => state.open.length > 0);
	const isSetupRestorable = useFeatureState(shell.setup.$isDismissed) && hasSetupLeft;
	return (
		<Menu
			onOpenChange={(isOpen) => {
				if (isOpen) {
					void commands.branches(workspace.root).then(setBranches, () => setBranches([]));
				}
			}}
		>
			{/* The workspace's mark alone, so the bar keeps room for the modes; its name shows on hover and heads the menu */}
			<Tooltip content={name} side="top">
				<MenuTrigger
					aria-label={name}
					className="hover:bg-fill-hover data-popup-open:bg-fill-pressed focus-visible:outline-ring-inset flex size-(--control-h) shrink-0 items-center justify-center rounded transition-colors duration-100 outline-none select-none"
				>
					<Avatar name={name} size="md" />
				</MenuTrigger>
			</Tooltip>
			{branch != null ? <BranchChip branch={branch} /> : null}
			<MenuContent side="top" align="start" className="w-(--w-menu)">
				{/*
				 * The workspaces as Notion's switcher lists them, one row each at the menu's height: the open one first,
				 * checked and not a row to choose, then the others opened lately on this device
				 */}
				<Row isChecked className="font-semibold">
					<Avatar name={name} size="xs" />
					<span className="truncate">{name}</span>
				</Row>
				{recent.map((path) => {
					const folder = folderName(path);
					return (
						<MenuItem key={path} title={path} onClick={() => onOpen(path)}>
							<Avatar name={folder} size="xs" />
							<span className="truncate">{folder}</span>
						</MenuItem>
					);
				})}
				<MenuSeparator />
				<MenuItem onClick={onSwitch}>
					<FolderOpenIcon />
					Open another workspace…
				</MenuItem>
				{branches.length > 1 ? <BranchMenu branches={branches} /> : null}
				{isSetupRestorable ? (
					<MenuItem
						onClick={() => {
							shell.setup.restore();
							shell.showMode('pages');
						}}
					>
						<ListTodoIcon />
						Finish setting up
					</MenuItem>
				) : null}
				{/* A rare action, as Notion keeps Trash at its sidebar's foot */}
				<MenuItem onClick={() => shell.openTrash()}>
					<Trash2Icon />
					Trash
				</MenuItem>
				<MenuSeparator />
				{/* Which Kioku this is, and the license it comes under; Settings › About has the rest */}
				<MenuFoot>
					<span>v{VERSION}</span>
					<span aria-hidden>·</span>
					<MenuFootLink onClick={() => openLink('url', appConfig.links.license)}>
						License
					</MenuFootLink>
				</MenuFoot>
			</MenuContent>
		</Menu>
	);
};

/** A workspace's folder name, which names a workspace that isn't open, as Home's cards do before they read it */
function folderName(path: string): string {
	return path.split('/').findLast((part) => part !== '') ?? path;
}

/**
 * Switching branch, shown only once the workspace has more than one. Only versions move between branches, so edits
 * not in a version yet are saved as one first, when the person says so.
 */
const BranchMenu: React.FC<{ branches: string[] }> = (props) => {
	const { branches } = props;
	const { versions } = useWorkspace();
	const current = useFeatureState(versions.$sync).branch;

	const switchTo = (branch: string): void => {
		if (branch === current) {
			return;
		}
		if (!versions.$changes.get().length) {
			void tryOrTell(`Couldn't switch to ${branch}`, () => versions.switchBranch(branch));
			return;
		}
		toasts.add({
			title: `Switch to ${branch}?`,
			description: "Your edits aren't in a version yet.",
			actionProps: {
				children: 'Save a version and switch',
				onClick: () =>
					void tryOrTell(`Couldn't switch to ${branch}`, () => versions.switchBranch(branch, true))
			}
		});
	};

	return (
		<MenuSubmenu>
			<MenuSubTrigger>
				<GitBranchIcon />
				Branch
			</MenuSubTrigger>
			<MenuSubContent>
				<MenuRadioGroup value={current} onValueChange={(branch: string) => switchTo(branch)}>
					{branches.map((branch) => (
						<MenuRadioItem key={branch} value={branch} closeOnClick>
							<span className="truncate">{branch}</span>
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			</MenuSubContent>
		</MenuSubmenu>
	);
};

interface TWorkspaceMenuProps {
	shell: ShellCx;
	/** The other workspaces opened lately on this device, newest first */
	recent: string[];
	onOpen: (path: string) => void;
	/** Chooses another folder to open */
	onSwitch: () => void;
}

/**
 * Notion's Favorites: starred pages and databases, from kioku.yaml, each like its row under Pages. Its heading folds
 * it, as Pages' does.
 */
const Favorites: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const favorites = useFeatureState(workspace.tree.$favorites);
	const isOpen = useFeatureState(shell.$isFavoritesOpen);
	// Recomputed with the files, so a deleted favorite leaves and a restored one comes back
	const files = useFeatureState(workspace.tree.$files);
	const nodes = React.useMemo(
		() =>
			favorites
				.filter((path) => files.some((f) => f.path === path))
				.map((path) => nodeOf(workspace, path)),
		[workspace, favorites, files]
	);
	// Like Notion's, Favorites show once there is one; a page dropped on the heading goes first
	if (!nodes.length) {
		return null;
	}
	return (
		<>
			<div data-tree-zone="favorites" className="mt-(--sidebar-section-gap)">
				<SidebarSection
					label="Favorites"
					isOpen={isOpen}
					onToggle={(next) => shell.setFavoritesOpen(next)}
				/>
			</div>
			{isOpen ? <PageTree label="Favorites" nodes={nodes} isFavorite /> : null}
		</>
	);
};

/**
 * Pages or Favorites as ARIA's tree, one Tab stop with a roving focus: the row last focused, or the first row while
 * none was or it went. Each row takes the keys of VS Code's explorer: ↑ and ↓ move, → opens a row or goes to its
 * first row inside, ← closes it or goes to its parent, Home and End go to the ends, Enter opens the page, and Shift+F10
 * or the context-menu key opens the row's menu.
 */
const PageTree: React.FC<{ label: string; nodes: TTreeNode[]; isFavorite?: boolean }> = (props) => {
	const { label, nodes, isFavorite = false } = props;
	const workspace = useWorkspace();
	const { shell } = React.use(TreeContext);
	const ref = React.useRef<HTMLDivElement>(null);
	const [stop, setStop] = React.useState<string | null>(null);
	// Rows fold and go with the tree and its expanded rows, so the stop goes back to the first row when its row does
	const expanded = useFeatureState(shell.$expanded);
	React.useEffect(() => {
		if (
			stop != null &&
			ref.current?.querySelector(`[data-tree-key="${CSS.escape(stop)}"]`) == null
		) {
			setStop(null);
		}
	}, [stop, expanded, nodes]);
	const value = React.useMemo(() => ({ stop, setStop }), [stop]);
	return (
		<TreeStopContext value={value}>
			<div ref={ref} role="tree" aria-label={label} className="flex flex-col">
				{rowKeys(workspace, nodes).map(([key, node], i) => (
					<TreeItem
						key={key}
						node={node}
						depth={0}
						parent=""
						isFavorite={isFavorite}
						isFirst={i === 0}
					/>
				))}
			</div>
		</TreeStopContext>
	);
};

/** The key of the tree's row that holds its Tab stop, `null` for its first row */
const TreeStopContext = React.createContext<{
	stop: string | null;
	setStop: (key: string) => void;
}>({ stop: null, setStop: () => {} });

/** The row a key moves to from `row`, in the order the tree shows its rows */
function treeTarget(row: HTMLElement, key: string): HTMLElement | undefined {
	const rows = Array.from(
		row.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []
	);
	const at = rows.indexOf(row);
	const level = (el: HTMLElement | undefined): number =>
		Number(el?.getAttribute('aria-level') ?? 0);
	switch (key) {
		case 'ArrowDown':
			return rows[at + 1];
		case 'ArrowUp':
			return rows[at - 1];
		case 'Home':
			return rows[0];
		case 'End':
			return rows.at(-1);
		case 'child':
			return level(rows[at + 1]) > level(row) ? rows[at + 1] : undefined;
		case 'parent':
			return rows.slice(0, at).findLast((el) => level(el) < level(row));
		default:
			return undefined;
	}
}

/** The shell, the drag and the databases' views, for every row of the tree */
const TreeContext = React.createContext<TTreeContext>(null as unknown as TTreeContext);

interface TTreeContext {
	shell: ShellCx;
	drag: TTreeDrag;
	/** Every database by folder, as Rust reads them, whose views show under it */
	schemas: ReadonlyMap<string, TDatabaseSchema>;
}

/** Whether your edits have waited long enough for the footer to say "Not in a version yet" */
const OverdueContext = React.createContext(false);

const TreeItem: React.FC<TTreeItemProps> = (props) => {
	const {
		node,
		depth,
		parent,
		isFavorite: isFavoriteRow = false,
		inFavorites = isFavoriteRow,
		isFirst = false
	} = props;
	const workspace = useWorkspace();
	const { shell, drag, schemas } = React.use(TreeContext);
	const { stop, setStop } = React.use(TreeStopContext);
	// Favorites and Pages expand their rows apart, as in Notion
	const key = `${inFavorites ? 'f:' : ''}${node.path}`;
	const isStop = stop === key || (stop == null && isFirst);
	const isShown = useCompute(workspace.tabs.$path, (p) => p === node.path, [node.path]);
	const hasChanges = useCompute(
		workspace.versions.$changes,
		(changes) => changes.some((c) => c.path === node.path || c.path.startsWith(`${node.path}/`)),
		[node.path]
	);
	// "Not in a version yet" once the edits have waited
	const isVersionOverdue = React.use(OverdueContext);
	const dot = hasChanges && isVersionOverdue ? 'yours' : null;
	// The folder holding this row's children in the tree: its own path, or a page's folder of subpages. A database's
	// rows aren't in the tree, as in Notion, so opening one doesn't expand the database.
	const holder =
		node.kind === 'page' ? (node.companion ?? null) : node.kind === 'folder' ? node.path : null;
	// Also while the open page moves inside it, so the move shows at once where the page goes
	const holdsOpenPage = useCompute(
		workspace.tabs.$path,
		(p) =>
			p != null && ((holder != null && p.startsWith(`${holder}/`)) || showsMovingBelow(node, p)),
		[holder, node]
	);
	// Kept on this device, so a reload opens the same rows
	const isExpanded = useCompute(shell.$expanded, (list) => list.includes(key), [key]);
	const setIsExpanded = (next: boolean): void => shell.setExpanded(key, next);
	// Opening a page inside, from a link or search, reveals it like Notion's sidebar does
	React.useEffect(() => {
		if (holdsOpenPage) {
			shell.setExpanded(key, true);
		}
	}, [holdsOpenPage, shell, key]);
	const [isRenaming, setIsRenaming] = React.useState(false);
	const isFolder = node.kind === 'folder';
	// Any page can hold subpages, kept in the folder of the same name next to it
	const folderInside = node.folder;
	const canHoldPages = node.kind !== 'database';
	// A database's views, in database.yaml's order; one without any shows Kioku's default view
	const views = node.kind === 'database' ? viewsOf(schemas.get(node.path)) : NO_VIEWS;
	const canExpand = isFolder || node.children.length > 0 || views.length > 0;
	// An expanded database marks the view it shows rather than itself, and draws no fill of its own, hovered or not
	const isActive = isShown && !(views.length > 0 && isExpanded);
	const isCurrentWithin = isShown && !isActive;
	const canRename = node.kind === 'page';
	// As typed in the page's title, before the rename to it is written
	const title = pageName(useShownTitle(node.path, node.title));
	const ownIcon = usePageIcon(node.path);
	const companionIcon = usePageIcon(node.companion);
	const isFavorite = useCompute(workspace.tree.$favorites, (list) => list.includes(node.path), [
		node.path
	]);
	const Icon =
		node.kind === 'database' ? Table2Icon : node.kind === 'page' ? FileTextIcon : FolderIcon;

	// MARK: - Actions

	const canPeek = node.kind === 'page';

	// A plain folder opens as a list of its pages and shows them in the tree too
	const open = (target: TOpenTarget): void => {
		if (isFolder && target === 'current-tab') {
			setIsExpanded(true);
		}
		workspace.tabs.open(node.path, target);
	};

	const newPageInside = (): void => {
		setIsExpanded(true);
		void workspace.maker.createPage(folderInside);
	};

	const newDatabaseInside = (): void => {
		setIsExpanded(true);
		void tryOrTell("Couldn't make the database", () =>
			workspace.maker.createDatabase(folderInside)
		);
	};

	const actions = pageActions({
		workspace,
		shell,
		path: node.path,
		place: 'sidebar',
		kind: node.kind,
		isFavorite,
		page: null,
		settings: null,
		isMarkdownMode: false,
		sidebar: {
			rename: canRename ? () => setIsRenaming(true) : undefined,
			newPageInside: canHoldPages ? newPageInside : undefined,
			newDatabaseInside: canHoldPages ? newDatabaseInside : undefined
		}
	});

	// A page's or database's menu ends in who edited it last, as Notion's sidebar menu does; a plain folder has none
	const lastEdited = isFolder ? null : <LastEditedFooter path={node.path} />;

	// ⌘⇧R renames the open page here, in its row, when the row shows
	useListener(shell.$renamingPath, ({ value: asked }) => {
		if (asked === node.path && canRename && !isFavoriteRow) {
			shell.$renamingPath.set(null);
			setIsRenaming(true);
		}
	});

	// Right-click opens the row's "…" menu at the pointer, as Notion's sidebar does
	const [menuAt, setMenuAt] = React.useState<TPointerMenuProps['at']>(null);
	const onContextMenu = (e: React.MouseEvent<HTMLElement>): void => {
		e.preventDefault();
		// The context-menu key gives no pointer, so the menu opens under the row's label
		const isFromKeys = e.clientX === 0 && e.clientY === 0;
		const owner = e.currentTarget;
		setMenuAt({ ...(isFromKeys ? menuSpot(owner) : { x: e.clientX, y: e.clientY }), owner });
	};
	const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
		// Keys in the row's own buttons and its rename field are theirs
		if (isRenaming || e.target !== e.currentTarget || e.metaKey || e.altKey || e.ctrlKey) {
			return;
		}
		const row = e.currentTarget;
		const go = (to: string): void => treeTarget(row, to)?.focus();
		if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
			setMenuAt({ ...menuSpot(row), owner: row });
		} else if (e.shiftKey) {
			return;
		} else if (e.key === 'Enter') {
			open('current-tab');
		} else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
			go(e.key);
		} else if (e.key === 'ArrowRight') {
			if (canExpand && !isExpanded) {
				setIsExpanded(true);
			} else {
				go('child');
			}
		} else if (e.key === 'ArrowLeft') {
			if (canExpand && isExpanded) {
				setIsExpanded(false);
			} else {
				go('parent');
			}
		} else {
			return;
		}
		e.preventDefault();
	};

	// MARK: - UI

	const isOpen = canExpand && isExpanded;
	const isDragged = drag.dragging?.item.node.path === node.path;
	const isDropInside = drag.dragging?.drop?.inside === key;

	return (
		<>
			<TreeRow
				render={
					<div
						role="treeitem"
						tabIndex={isStop ? 0 : -1}
						aria-label={title}
						aria-level={depth + 1}
						aria-expanded={canExpand ? isExpanded : undefined}
						aria-selected={isActive}
						aria-busy={node.isMoving === true ? true : undefined}
					/>
				}
				isActive={isActive}
				isCurrentWithin={isCurrentWithin}
				onFocus={(e: React.FocusEvent<HTMLElement>) => {
					if (e.target === e.currentTarget) {
						setStop(key);
					}
				}}
				{...treeRowProps({ key, node, parent, depth, isFavorite: isFavoriteRow, isOpen })}
				onPointerDown={(e: React.PointerEvent<HTMLElement>) => {
					if (!isRenaming) {
						drag.start({ node, isFavorite: isFavoriteRow }, e);
					}
				}}
				onClick={(e: React.MouseEvent) => {
					if (e.button !== 0 || isRenaming || drag.wasDropped()) {
						return;
					}
					if (canPeek && isPeekClick(e)) {
						workspace.peekPage(node.path);
					} else {
						open(openTargetOf(e));
					}
				}}
				// Middle click opens the page in a tab behind; on mouse down it would start scrolling
				onMouseDown={(e: React.MouseEvent) => {
					if (e.button === 1) {
						e.preventDefault();
					}
				}}
				onMouseUp={(e: React.MouseEvent) => {
					if (e.button === 1 && !isRenaming) {
						open('background-tab');
					}
				}}
				onKeyDown={onKeyDown}
				onContextMenu={isRenaming ? undefined : onContextMenu}
				depth={depth}
				icon={
					ownIcon != null ? (
						<IconGlyph icon={ownIcon} owner={node.path} size="sidebar" />
					) : companionIcon != null && node.companion != null ? (
						<IconGlyph icon={companionIcon} owner={node.companion} size="sidebar" />
					) : (
						<Icon />
					)
				}
				isExpanded={isExpanded}
				onExpandedChange={canExpand ? setIsExpanded : undefined}
				expandLabel={
					node.kind === 'database'
						? isExpanded
							? 'Hide views'
							: 'Show views'
						: isExpanded
							? 'Hide pages inside'
							: 'Show pages inside'
				}
				status={
					dot != null ? (
						<span data-state={dot} className={cn('mr-1 size-1.5 rounded-full', STATE_DOT[dot])} />
					) : undefined
				}
				actions={
					<>
						<TreeItemMenu actions={actions} foot={lastEdited} />
						{canHoldPages ? (
							<IconButton label="New page inside" tabIndex={-1} onClick={newPageInside}>
								<PlusIcon />
							</IconButton>
						) : (
							// A database's +, as its New: a row from its default template, opened here
							<IconButton
								label="New page inside"
								tabIndex={-1}
								onClick={() =>
									void tryOrTell("Couldn't add the page", () => newRowInTab(workspace, node.path))
								}
							>
								<PlusIcon />
							</IconButton>
						)}
					</>
				}
				className={cn(
					isDragged && 'opacity-40',
					node.isMoving === true && 'animate-moving',
					isDropInside &&
						'bg-primary/15 data-active:bg-primary/15 not-data-active:hover:bg-primary/15'
				)}
			>
				{isRenaming ? (
					<RenameInput
						initial={node.title}
						onDone={(title) => {
							setIsRenaming(false);
							if (title != null) {
								void tryOrTell("Couldn't rename the page", () =>
									workspace.pages.rename(node.path, title)
								);
							}
						}}
					/>
				) : (
					<span className="label-fade flex-1">{title}</span>
				)}
				{/* A move still on its way after a moment, see `FileTree.showMove` */}
				{node.isMoving === true ? (
					<span className="animate-moving-in mr-1 flex">
						<Spinner />
					</span>
				) : null}
			</TreeRow>
			<PointerMenu at={menuAt} onClose={() => setMenuAt(null)} className="w-(--w-menu)">
				<TreeActionRows actions={actions} />
				{lastEdited}
			</PointerMenu>
			{isOpen
				? views.map((view) => (
						<ViewItem
							key={`${key}:view:${view.name}`}
							treeKey={`${key}:view:${view.name}`}
							folder={node.path}
							view={view}
							views={views}
							depth={depth + 1}
						/>
					))
				: null}
			{isOpen
				? rowKeys(workspace, node.children).map(([key, child]) => (
						<TreeItem
							key={key}
							node={child}
							depth={depth + 1}
							parent={folderInside}
							inFavorites={inFavorites}
						/>
					))
				: null}
		</>
	);
};

const NO_VIEWS: readonly TView[] = [];

/** A database's views as the sidebar lists them: its own, or Kioku's default view while it has none */
function viewsOf(schema: TDatabaseSchema | undefined): readonly TView[] {
	if (schema == null) {
		return NO_VIEWS;
	}
	return schema.views.length > 0 ? schema.views : [DEFAULT_VIEW];
}

/**
 * One of a database's views under it, as Notion's sidebar lists them: a click opens the database on that view, here
 * or, with ⌘, in a new tab. It is marked while its database shows it. It moves and opens with the tree's keys, and a
 * drag doesn't take it, as a view belongs to its database.
 */
const ViewItem: React.FC<TViewItemProps> = (props) => {
	const { treeKey, folder, view, views, depth } = props;
	const workspace = useWorkspace();
	const { stop, setStop } = React.use(TreeStopContext);
	const { root } = workspace;
	// The view picked last, else the database's first, as its view bar shows it
	const isShownView = useCompute($shownViews, () => {
		const name = shownView(root, folder);
		const shown = views.some((v) => v.name === name) ? name : views[0]?.name;
		return shown === view.name;
	}, [root, folder, views, view.name]);
	const isOpenHere = useCompute(workspace.tabs.$path, (p) => p === folder, [folder]);
	const isActive = isOpenHere && isShownView;
	const Icon = layoutOf(view).icon;
	const open = (target: TOpenTarget): void => {
		showView(root, folder, view.name);
		workspace.tabs.open(folder, target);
	};
	const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
		if (e.target !== e.currentTarget || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) {
			return;
		}
		const row = e.currentTarget;
		if (e.key === 'Enter') {
			open('current-tab');
		} else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
			treeTarget(row, e.key)?.focus();
		} else if (e.key === 'ArrowLeft') {
			treeTarget(row, 'parent')?.focus();
		} else {
			return;
		}
		e.preventDefault();
	};
	return (
		<TreeRow
			render={
				<div
					role="treeitem"
					tabIndex={stop === treeKey ? 0 : -1}
					aria-label={view.name}
					aria-level={depth + 1}
					aria-selected={isActive}
				/>
			}
			isActive={isActive}
			data-tree-view-of={folder}
			onFocus={(e: React.FocusEvent<HTMLElement>) => {
				if (e.target === e.currentTarget) {
					setStop(treeKey);
				}
			}}
			onClick={(e: React.MouseEvent) => {
				if (e.button === 0) {
					open(openTargetOf(e));
				}
			}}
			onKeyDown={onKeyDown}
			depth={depth}
			icon={<Icon className="text-faint" />}
		>
			<span className="label-fade flex-1">{view.name}</span>
		</TreeRow>
	);
};

interface TViewItemProps {
	/** Its key in the tree, for the tree's Tab stop */
	treeKey: string;
	/** Its database's folder */
	folder: string;
	view: TView;
	/** Every view of its database, in order */
	views: readonly TView[];
	depth: number;
}

interface TTreeItemProps {
	node: TTreeNode;
	depth: number;
	/** The folder the row is in, `''` for the top level and for a favorite */
	parent: string;
	/** A favorite itself, at the top of Favorites */
	isFavorite?: boolean;
	/** Under Favorites, a favorite or a page inside one */
	inFavorites?: boolean;
	/** The tree's first row, its Tab stop while no other row has been focused */
	isFirst?: boolean;
}

/** Where a row's menu opens from the keyboard: under its start, as a click there would put it */
function menuSpot(row: HTMLElement): { x: number; y: number } {
	const box = row.getBoundingClientRect();
	return { x: box.left + 8, y: box.bottom };
}

/** The row's actions behind "…", the same as its right-click menu, and `foot` under them */
const TreeItemMenu: React.FC<{ actions: TPageAction[][]; foot: React.ReactNode }> = (props) => {
	const { actions, foot } = props;
	return (
		<Menu>
			<MenuTrigger
				render={
					// Out of the Tab order, so the tree is one stop; Shift+F10 opens the same menu
					<IconButton label="More" tabIndex={-1}>
						<EllipsisIcon />
					</IconButton>
				}
			/>
			<MenuContent className="w-(--w-menu)">
				<TreeActionRows actions={actions} />
				{foot}
			</MenuContent>
		</Menu>
	);
};

const TreeActionRows: React.FC<{ actions: TPageAction[][] }> = (props) =>
	props.actions.map((group, g) => (
		<React.Fragment key={group[0]?.id}>
			{g > 0 ? <MenuSeparator /> : null}
			{group.map((action) => (
				<MenuItem
					key={action.id}
					intent={action.isDanger === true ? 'error' : 'neutral'}
					onClick={action.run}
				>
					<action.icon />
					{action.label}
					{action.shortcut != null ? <MenuShortcut>{action.shortcut}</MenuShortcut> : null}
				</MenuItem>
			))}
		</React.Fragment>
	));

const RenameInput: React.FC<{ initial: string; onDone: (title: string | null) => void }> = (
	props
) => {
	const { initial, onDone } = props;
	return (
		<input
			autoFocus
			defaultValue={initial}
			onFocus={(e) => e.currentTarget.select()}
			onClick={(e) => e.stopPropagation()}
			onBlur={(e) => {
				const title = e.currentTarget.value.trim();
				onDone(title === '' || title === initial ? null : title);
			}}
			onKeyDown={(e) => {
				e.stopPropagation();
				// Escape keeps the name as typed, as Enter does and as Notion's rename does
				if (e.key === 'Enter' || e.key === 'Escape') {
					e.currentTarget.blur();
				}
			}}
			// size: a name field inside the row, a regular field's height in the row's 32
			className="text-base-content bg-base-100 shadow-card -ml-1 h-(--h-control-regular) min-w-0 flex-1 rounded px-1 text-sm outline-none"
		/>
	);
};

/*
 * Rows keyed by who their page is, so a row and its open menu stay as the page is renamed. A page's old path keeps
 * its key until the tree is read again, so one made there meanwhile falls back to its path rather than share it.
 */
function rowKeys(workspace: WorkspaceCx, nodes: TTreeNode[]): [string, TTreeNode][] {
	const seen = new Set<string>();
	return nodes.map((node) => {
		const key = workspace.paths.pageKey(node.path);
		if (seen.has(key)) {
			return [node.path, node];
		}
		seen.add(key);
		return [key, node];
	});
}
