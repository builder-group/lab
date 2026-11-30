import { useCompute, useFeatureState } from 'feature-react/state';
import {
	ChevronDown,
	ChevronRight,
	Ellipsis,
	FileText,
	Folder,
	FolderOpen,
	History,
	House,
	Pencil,
	Plus,
	Search,
	Star,
	StarOff,
	Table2,
	Trash2
} from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	Avatar,
	IconButton,
	Kbd,
	Menu,
	MenuContent,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuShortcut,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuTrigger,
	ResizeRail,
	SidebarRow,
	SidebarSection,
	SidePeekIcon,
	toasts,
	Tooltip,
	tryOrTell
} from '@/components';
import { commands, isNative, showContextMenu, type TContextMenuItem } from '@/environment';
import { BUILD, cn, useNow, useScrollEdges } from '@/lib';
import { VersionsTab } from '../source-control';
import {
	baseName,
	childFolder,
	IconGlyph,
	isPeekClick,
	openTargetOf,
	orderName,
	PageIcon,
	pageTitle,
	parentPath,
	usePageIcon,
	useWorkspace,
	type TOpenTarget,
	type TTreeNode
} from '../workspace';
import { moveToTrash, nodeOf } from './page-actions';
import { SIDEBAR_WIDTH, type ShellCx, type TSidebarTab } from './ShellCx';
import { BranchChip, STATE_DOT, StatusFooter } from './StatusFooter';
import { syncLabel } from './sync-view';
import { Trash } from './Trash';
import { childrenOf, treeRowProps, useTreeDrag, type TTreeDrag } from './tree-drag';
import { useSyncView } from './use-sync-view';

export const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { shell, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.$pageTree);
	const isOpen = useFeatureState(shell.$isSidebarOpen);
	const width = useFeatureState(shell.$sidebarWidth);
	const isResizing = useFeatureState(shell.$isSidebarResizing);
	const treeRef = React.useRef<HTMLDivElement>(null);
	const treeEdges = useScrollEdges(treeRef, 'y');
	const tab = useFeatureState(shell.$sidebarTab);
	const versionsPart = useFeatureState(shell.$versionsPart);
	const openPath = useFeatureState(workspace.$openPath);
	const tabsId = React.useId();

	// Opening a page, from a tab, a link or ⌘J, scrolls its row under Pages into view once its parents expand
	React.useEffect(() => {
		const frame = requestAnimationFrame(() => {
			treeRef.current
				?.querySelector('[role="group"][aria-label="Pages"] [data-active]')
				?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		});
		return () => cancelAnimationFrame(frame);
	}, [openPath, tree]);
	useFeatureState(workspace.versions.$unversionedSince);
	const isVersionOverdue = workspace.versions.isOverdue(useNow(30_000));

	// MARK: - Drag

	const drag = useTreeDrag({
		containerRef: treeRef,
		tree: () => workspace.$pageTree.get(),
		favorites: () => workspace.$favorites.get(),
		onRest: (key) => shell.setExpanded(key, true),
		onDrop: (item, drop) => {
			const { path } = item.node;
			if (drop.kind === 'favorite') {
				void tryOrTell("Couldn't change Favorites", () =>
					workspace.setFavorite(path, true, drop.before ?? undefined)
				);
				return;
			}
			const shown = childrenOf(workspace.$pageTree.get(), drop.folder).map((c) =>
				orderName(c.path)
			);
			const next = [...drop.others];
			next.splice(drop.index, 0, orderName(path));
			const isUnchanged = parentPath(path) === drop.folder && next.join('\n') === shown.join('\n');
			if (isUnchanged) {
				return;
			}
			if (drop.inside != null) {
				shell.setExpanded(drop.inside, true);
			}
			void tryOrTell("Couldn't move the page", () =>
				workspace.place(path, drop.folder, drop.others, drop.index)
			);
		}
	});
	const { dragging } = drag;
	const treeContext: TTreeContext = { shell, drag };

	return (
		<nav
			aria-label="Sidebar"
			aria-hidden={!isOpen}
			inert={!isOpen}
			style={{ width: isOpen ? width : 0 }}
			// Clipped rather than hidden, so scrolling a row into view never shifts the whole sidebar
			className={cn(
				'relative shrink-0 overflow-clip',
				!isResizing && 'ease-out-quint transition-[width]',
				isOpen ? 'duration-base' : 'duration-fast'
			)}
		>
			{/* Like Capy's, the content fades and slides as the sidebar closes, and back in a moment after it opens */}
			<div
				style={{ width }}
				className={cn(
					'ease-out-quint flex h-full flex-col transition-[opacity,translate]',
					isOpen
						? 'duration-base translate-x-0 opacity-100 delay-[40ms]'
						: '-translate-x-4 opacity-0 delay-0 duration-[120ms]'
				)}
			>
				{/* Notion's layout in both tabs: search on top, the tabs, their content, and the workspace at the bottom */}
				<div className="flex shrink-0 flex-col gap-2 px-2 pb-2">
					<SearchField onClick={() => shell.$isPaletteOpen.set(true)} />
					<SidebarTabs id={tabsId} tab={tab} onSelect={(next) => shell.showTab(next)} />
				</div>

				{/* The pages stay mounted while Versions shows, so folders keep their expanded state */}
				<div
					ref={treeRef}
					{...treeEdges}
					role="tabpanel"
					id={`${tabsId}-home`}
					aria-labelledby={`${tabsId}-home-tab`}
					hidden={tab !== 'home'}
					className="scroll-fade-y relative flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2"
				>
					<OverdueContext value={isVersionOverdue}>
						<TreeContext value={treeContext}>
							<Favorites />
							<SidebarSection
								label="Pages"
								className="mt-1"
								action={
									<IconButton
										label="New page"
										shortcut="⌘N"
										size="2xs"
										onClick={() => void workspace.createPage('')}
									>
										<Plus />
									</IconButton>
								}
							/>
							<div role="group" aria-label="Pages" className="flex flex-col gap-px">
								{tree.map((node) => (
									<TreeItem key={node.path} node={node} depth={0} parent="" />
								))}
							</div>
							{/* The space below the pages takes a page dragged there to the end of the top level */}
							<div data-tree-zone="end" className="min-h-4 flex-1" />
						</TreeContext>
					</OverdueContext>
					{dragging?.drop?.line != null ? (
						<div
							aria-hidden
							className="bg-primary/40 pointer-events-none absolute right-2 z-10 h-[3px] -translate-y-1/2 rounded-full"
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
								className="bg-card shadow-card text-foreground pointer-events-none fixed z-[600] flex h-7 items-center gap-1.5 truncate rounded px-2 text-sm opacity-90"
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
				{tab === 'versions' ? (
					<div
						role="tabpanel"
						id={`${tabsId}-versions`}
						aria-labelledby={`${tabsId}-versions-tab`}
						className="flex min-h-0 flex-1 flex-col"
					>
						<VersionsTab
							part={versionsPart}
							onPartChange={(part) => shell.chooseVersionsPart(part)}
						/>
					</div>
				) : null}

				<footer className="border-border-1 flex shrink-0 flex-col gap-px border-t-[0.5px] p-2">
					<Trash shell={shell} />
					<StatusFooter shell={shell} />
					<WorkspaceMenu shell={shell} onSwitch={onSwitch} onClose={onClose} />
				</footer>
			</div>
			{isOpen ? (
				<ResizeRail
					label="Resize sidebar"
					size={width}
					min={SIDEBAR_WIDTH.min}
					max={SIDEBAR_WIDTH.max}
					onResize={(next) => shell.resizeSidebar(next)}
					onResizeEnd={() => shell.saveSidebarWidth()}
				/>
			) : null}
		</nav>
	);
};

interface TSidebarProps {
	shell: ShellCx;
	onSwitch: () => void;
	onClose: () => void;
}

/** Notion's search at the top of the sidebar: a field-like row with its shortcut, opening ⌘K */
const SearchField: React.FC<{ onClick: () => void }> = (props) => {
	const { onClick } = props;
	return (
		<button
			type="button"
			aria-label="Search"
			onClick={onClick}
			className="bg-card text-muted-foreground-2 hover:text-foreground border-border-2 focus-visible:outline-ring-inset flex h-7 w-full shrink-0 items-center gap-2 rounded-md border-[0.5px] px-2 text-left text-sm transition-colors duration-100 outline-none select-none"
		>
			<Search className="size-(--icon-row) shrink-0" />
			<span className="flex-1 truncate">Search</span>
			<Kbd variant="chip">⌘K</Kbd>
		</button>
	);
};

const TABS: {
	tab: TSidebarTab;
	label: string;
	icon: React.FC<{ className?: string }>;
	shortcut?: string;
}[] = [
	{ tab: 'home', label: 'Home', icon: House },
	// Notion's version history reads as a clock turning back, clearer than a git branch when shown as an icon alone
	{ tab: 'versions', label: 'Versions', icon: History, shortcut: '⇧⌘G' }
];

/**
 * Notion's tabs under search: the current one a filled pill with its icon and name, the others their icon alone,
 * named with their shortcut on hover. The name slides open and closed as the tab changes.
 */
const SidebarTabs: React.FC<TSidebarTabsProps> = (props) => {
	const { id, tab, onSelect } = props;
	const onKeyDown = (e: React.KeyboardEvent): void => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
			return;
		}
		e.preventDefault();
		const next = tab === 'home' ? 'versions' : 'home';
		onSelect(next);
		document.getElementById(`${id}-${next}-tab`)?.focus();
	};
	return (
		<div
			role="tablist"
			aria-label="Sidebar tabs"
			className="flex items-center gap-0.5"
			onKeyDown={onKeyDown}
		>
			{TABS.map((item) => {
				const isSelected = item.tab === tab;
				return (
					<Tooltip key={item.tab} content={item.label} shortcut={item.shortcut}>
						<button
							type="button"
							role="tab"
							id={`${id}-${item.tab}-tab`}
							aria-selected={isSelected}
							aria-controls={`${id}-${item.tab}`}
							tabIndex={isSelected ? 0 : -1}
							onClick={() => onSelect(item.tab)}
							className={cn(
								'focus-visible:outline-ring-inset flex h-7 items-center rounded-md px-1.5 text-sm font-medium transition-colors duration-100 outline-none select-none',
								isSelected
									? 'bg-secondary-hover text-foreground'
									: 'text-muted-foreground-2 hover:bg-section hover:text-foreground'
							)}
						>
							<item.icon className="size-(--icon-row) shrink-0" />
							{/* Kept in the tab while folded, so it still names the tab for assistive tech */}
							<span
								className={cn(
									'ease-out-quint duration-base grid transition-[grid-template-columns]',
									isSelected ? 'grid-cols-[1fr]' : 'grid-cols-[0fr]'
								)}
							>
								<span className="overflow-hidden whitespace-nowrap">
									<span className="pr-0.5 pl-1.5">{item.label}</span>
								</span>
							</span>
						</button>
					</Tooltip>
				);
			})}
		</div>
	);
};

interface TSidebarTabsProps {
	id: string;
	tab: TSidebarTab;
	onSelect: (tab: TSidebarTab) => void;
}

/**
 * The workspace's menu at the bottom of the sidebar, like Notion's, also where syncing lives while it needs nothing
 * from the person. It names the branch only off the main one.
 */
const WorkspaceMenu: React.FC<TWorkspaceMenuProps> = (props) => {
	const { shell, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const syncView = useSyncView();
	const sync = useFeatureState(workspace.versions.$sync);
	// Named only off the main branch, so the usual case shows nothing about git
	const branch = sync.isDefaultBranch ? null : sync.branch;
	const name = useFeatureState(workspace.$name);
	const [branches, setBranches] = React.useState<string[]>([]);
	return (
		<Menu
			onOpenChange={(isOpen) => {
				if (isOpen) {
					void workspace.versions.branches().then(setBranches, () => setBranches([]));
				}
			}}
		>
			<MenuTrigger render={<SidebarRow className="text-foreground" />}>
				<Avatar name={name} size="xs" className="-ml-px" />
				<span className="flex-1 truncate">{name}</span>
				{branch != null ? <BranchChip branch={branch} /> : null}
				<ChevronDown className="text-muted-foreground-3 size-(--icon-xs)" />
			</MenuTrigger>
			<MenuContent side="top" className="w-60">
				<MenuItem onClick={() => shell.$isSettingsOpen.set(true)}>
					Settings…
					<MenuShortcut>⌘,</MenuShortcut>
				</MenuItem>
				<MenuSeparator />
				<MenuItem onClick={onSwitch}>Open another workspace…</MenuItem>
				{isNative ? (
					<MenuItem onClick={() => void commands.revealInFinder(workspace.root, '')}>
						Reveal in Finder
					</MenuItem>
				) : null}
				<MenuItem onClick={() => shell.$isConnectOpen.set(true)}>Connect an agent…</MenuItem>
				<MenuItem onClick={() => shell.$isImportOpen.set(true)}>Import from Notion…</MenuItem>
				<MenuSeparator />
				{syncView == null ? (
					<MenuItem onClick={() => shell.openSettings('sync')}>Back up…</MenuItem>
				) : (
					<MenuItem onClick={() => shell.openSettings('sync')}>
						Backup
						<span
							title={syncView.detail}
							className={cn(
								'ml-auto truncate pl-3 text-xs',
								syncView.tone === 'needs' ? 'text-destructive' : 'text-muted-foreground-2'
							)}
						>
							{syncLabel(syncView)}
						</span>
					</MenuItem>
				)}
				{branches.length > 1 ? <BranchMenu branches={branches} /> : null}
				<MenuSeparator />
				<MenuItem onClick={onClose}>Close workspace</MenuItem>
				<MenuSeparator />
				<MenuItem className="text-muted-foreground-2 text-xs tabular-nums" onClick={copyBuild}>
					Kioku {BUILD}
				</MenuItem>
			</MenuContent>
		</Menu>
	);
};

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
		if (!versions.$yours.get().length) {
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
			<MenuSubTrigger>Branch</MenuSubTrigger>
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
	onSwitch: () => void;
	onClose: () => void;
}

/** Notion's Favorites: starred pages and databases, from kioku.yaml, each like its row under Pages */
const Favorites: React.FC = () => {
	const workspace = useWorkspace();
	const favorites = useFeatureState(workspace.$favorites);
	// Recomputed with the files, so a deleted favourite leaves and a restored one comes back
	const files = useFeatureState(workspace.$files);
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
			<div data-tree-zone="favorites" className="mt-3">
				<SidebarSection label="Favorites" />
			</div>
			<div role="group" aria-label="Favorites" className="flex flex-col gap-px">
				{nodes.map((node) => (
					<TreeItem key={node.path} node={node} depth={0} parent="" isFavorite />
				))}
			</div>
		</>
	);
};

/** The shell and the drag, for every row of the tree */
const TreeContext = React.createContext<TTreeContext>(null as unknown as TTreeContext);

interface TTreeContext {
	shell: ShellCx;
	drag: TTreeDrag;
}

/** Whether your edits have waited long enough for the footer to say "Not in a version yet" */
const OverdueContext = React.createContext(false);

const TreeItem: React.FC<TTreeItemProps> = (props) => {
	const {
		node,
		depth,
		parent,
		isFavorite: isFavoriteRow = false,
		inFavorites = isFavoriteRow
	} = props;
	const workspace = useWorkspace();
	const { shell, drag } = React.use(TreeContext);
	// Favorites and Pages expand their rows apart, as in Notion
	const key = `${inFavorites ? 'f:' : ''}${node.path}`;
	const isActive = useCompute(workspace.$openPath, (p) => p === node.path, [node.path]);
	const marker = useCompute(
		workspace.versions.$changes,
		(changes) => {
			const inside = changes.filter(
				(c) => c.path === node.path || c.path.startsWith(`${node.path}/`)
			);
			return inside.some((c) => c.origin === 'outside')
				? 'outside'
				: inside.length > 0
					? 'yours'
					: null;
		},
		[node.path]
	);
	// The footer's words for each dot: "to review", and "Not in a version yet" once your edits have waited
	const isVersionOverdue = React.use(OverdueContext);
	const dot =
		marker === 'outside' ? 'review' : marker === 'yours' && isVersionOverdue ? 'yours' : null;
	// The folder holding this row's children: its own path, or a page's folder of subpages
	const holder = node.kind === 'page' ? (node.companion ?? null) : node.path;
	const holdsOpenPage = useCompute(
		workspace.$openPath,
		(p) => holder != null && p != null && p.startsWith(`${holder}/`),
		[holder]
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
	const folderInside = childFolder(node);
	const canHoldPages = node.kind !== 'database';
	const canExpand = isFolder || node.children.length > 0;
	// Journal and review pages are named by their date
	const canRename = node.kind === 'page' && pageTitle(node.path) === baseName(node.path);
	const ownIcon = usePageIcon(node.path);
	const companionIcon = usePageIcon(node.companion);
	const isFavorite = useCompute(workspace.$favorites, (list) => list.includes(node.path), [
		node.path
	]);
	const Icon = node.kind === 'database' ? Table2 : node.kind === 'page' ? FileText : Folder;

	// MARK: - Actions

	const canPeek = node.kind === 'page';

	// A plain folder opens as a list of its pages and shows them in the tree too
	const open = (target: TOpenTarget): void => {
		if (isFolder && target === 'current-tab') {
			setIsExpanded(true);
		}
		workspace.open(node.path, target);
	};

	const newPageInside = (): void => {
		setIsExpanded(true);
		void workspace.createPage(folderInside);
	};

	const actions: TTreeAction[] = [
		...(canPeek
			? [
					{
						label: 'Open in side peek',
						icon: SidePeekIcon,
						run: () => workspace.peekPage(node.path)
					}
				]
			: []),
		...(canHoldPages ? [{ label: 'New page inside', icon: Plus, run: newPageInside }] : []),
		...(canRename ? [{ label: 'Rename', icon: Pencil, run: () => setIsRenaming(true) }] : []),
		...(isFolder
			? []
			: [
					{
						label: isFavorite ? 'Remove from Favorites' : 'Add to Favorites',
						icon: isFavorite ? StarOff : Star,
						run: () =>
							void tryOrTell("Couldn't change Favorites", () =>
								workspace.setFavorite(node.path, !isFavorite)
							)
					}
				]),
		...(isNative
			? [
					{
						label: 'Reveal in Finder',
						icon: FolderOpen,
						run: () => void commands.revealInFinder(workspace.root, node.path)
					}
				]
			: []),
		{
			// Kioku's Trash keeps it, as Notion's does
			label: 'Move to Trash',
			icon: Trash2,
			run: () => void moveToTrash(workspace, node),
			isDanger: true
		}
	];

	const onContextMenu = (e: React.MouseEvent): void => {
		if (!isNative) {
			return;
		}
		e.preventDefault();
		const items: TContextMenuItem[] = actions.flatMap((action) => [
			...(action.isDanger === true ? [{ separator: true as const }] : []),
			{ label: action.label, onSelect: action.run }
		]);
		void showContextMenu(items);
	};

	// MARK: - UI

	const isOpen = canExpand && isExpanded;
	const isDragged = drag.dragging?.item.node.path === node.path;
	const isDropInside = drag.dragging?.drop?.inside === key;

	return (
		<>
			<SidebarRow
				render={<div role="button" tabIndex={0} aria-label={node.title} />}
				isActive={isActive}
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
				onKeyDown={(e: React.KeyboardEvent) => {
					if (e.key === 'Enter' && !isRenaming) {
						open('current-tab');
					}
				}}
				onContextMenu={onContextMenu}
				style={{ paddingLeft: 8 + depth * 12 }}
				className={cn(
					'pr-1',
					isDragged && 'opacity-40',
					isDropInside &&
						'bg-primary/15 data-active:bg-primary/15 not-data-active:hover:bg-primary/15'
				)}
			>
				{/* Notion's leading slot: the row's icon, which turns into the chevron on hover when it holds pages */}
				<span className="relative -ml-0.5 flex size-5 shrink-0 items-center justify-center">
					<span
						className={cn(
							'flex items-center justify-center',
							canExpand && 'group-hover/row:opacity-0'
						)}
					>
						{ownIcon != null ? (
							<IconGlyph icon={ownIcon} owner={node.path} />
						) : companionIcon != null && node.companion != null ? (
							<IconGlyph icon={companionIcon} owner={node.companion} />
						) : (
							<Icon />
						)}
					</span>
					{canExpand ? (
						<button
							type="button"
							tabIndex={-1}
							aria-label={isExpanded ? 'Hide pages inside' : 'Show pages inside'}
							onClick={(e) => {
								e.stopPropagation();
								setIsExpanded(!isExpanded);
							}}
							className="hover:bg-secondary-hover absolute inset-0 hidden items-center justify-center rounded-[4px] group-hover/row:flex"
						>
							<ChevronRight
								className={cn(
									'text-muted-foreground-3 ease-out-quint size-(--icon-sm) transition-transform duration-150',
									isExpanded && 'rotate-90'
								)}
							/>
						</button>
					) : null}
				</span>
				{isRenaming ? (
					<RenameInput
						initial={node.title}
						onDone={(title) => {
							setIsRenaming(false);
							if (title != null) {
								void tryOrTell("Couldn't rename the page", () =>
									workspace.rename(node.path, title)
								);
							}
						}}
					/>
				) : (
					<span className="min-w-0 flex-1 truncate">{node.title}</span>
				)}
				{dot != null ? (
					<span
						data-state={dot}
						className={cn(
							'mr-1 size-1.5 shrink-0 rounded-full group-hover/row:hidden group-has-[[data-popup-open]]/row:hidden',
							STATE_DOT[dot]
						)}
					/>
				) : null}
				<div
					className="hidden items-center group-hover/row:flex group-has-[[data-popup-open]]/row:flex"
					onClick={(e) => e.stopPropagation()}
				>
					<TreeItemMenu actions={actions} />
					{canHoldPages ? (
						<IconButton label="New page inside" size="2xs" onClick={newPageInside}>
							<Plus />
						</IconButton>
					) : null}
				</div>
			</SidebarRow>
			{isOpen
				? node.children.map((child) => (
						<TreeItem
							key={child.path}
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

interface TTreeItemProps {
	node: TTreeNode;
	depth: number;
	/** The folder the row is in, `''` for the top level and for a favourite */
	parent: string;
	/** A favourite itself, at the top of Favorites */
	isFavorite?: boolean;
	/** Under Favorites, a favourite or a page inside one */
	inFavorites?: boolean;
}

interface TTreeAction {
	label: string;
	icon: React.FC<{ className?: string }>;
	run: () => void;
	isDanger?: boolean;
}

/** The row's actions behind "…", the same as its right-click menu */
const TreeItemMenu: React.FC<{ actions: TTreeAction[] }> = (props) => {
	const { actions } = props;
	return (
		<Menu>
			<MenuTrigger
				render={
					<IconButton label="More" size="2xs">
						<Ellipsis />
					</IconButton>
				}
			/>
			<MenuContent className="w-48">
				{actions.map((action) => (
					<React.Fragment key={action.label}>
						{action.isDanger === true ? <MenuSeparator /> : null}
						<MenuItem intent={action.isDanger === true ? 'danger' : 'neutral'} onClick={action.run}>
							<action.icon />
							{action.label}
						</MenuItem>
					</React.Fragment>
				))}
			</MenuContent>
		</Menu>
	);
};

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
				if (e.key === 'Enter') {
					e.currentTarget.blur();
				}
				if (e.key === 'Escape') {
					e.currentTarget.value = initial;
					e.currentTarget.blur();
				}
			}}
			className="text-foreground bg-card shadow-card -ml-1 h-6 min-w-0 flex-1 rounded px-1 text-sm outline-none"
		/>
	);
};

/** Copies which build this is, for telling which one is under review */
function copyBuild(): void {
	const text = `Kioku ${BUILD}`;
	navigator.clipboard.writeText(text).then(
		() => toasts.add({ title: `Copied ${text}`, type: 'success' }),
		() => toasts.add({ title: "The build couldn't be copied", type: 'error' })
	);
}
