import { useCompute, useFeatureState } from 'feature-react/state';
import {
	CalendarDays,
	CalendarRange,
	ChevronDown,
	ChevronRight,
	Ellipsis,
	FileText,
	Folder,
	FolderOpen,
	Pencil,
	Plus,
	Search,
	Star,
	StarOff,
	Sun,
	Table2,
	Trash2
} from 'lucide-react';
import React from 'react';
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
	toasts
} from '@/components';
import { isNative, revealInFinder, showContextMenu, type TContextMenuItem } from '@/environment';
import { BUILD, cn, useNow, useScrollEdges } from '@/lib';
import { ReviewSidebar } from '../review';
import {
	baseName,
	IconGlyph,
	openTargetOf,
	pageTitle,
	TEMPLATE_FOLDER,
	tryOrTell,
	usePageIcon,
	useWorkspace,
	type TOpenTarget,
	type TTreeNode
} from '../workspace';
import { importFromNotion } from './import-notion';
import { deleteWithUndo, nodeOf } from './page-actions';
import { SIDEBAR_WIDTH, type ShellCx } from './ShellCx';
import { STATE_DOT, StatusFooter } from './StatusFooter';
import { useSyncView } from './SyncDialog';

export const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { shell, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.$tree);
	const isOpen = useFeatureState(shell.$isSidebarOpen);
	const width = useFeatureState(shell.$sidebarWidth);
	const isResizing = useFeatureState(shell.$isSidebarResizing);
	const treeRef = React.useRef<HTMLDivElement>(null);
	const treeEdges = useScrollEdges(treeRef, 'y');
	const view = useFeatureState(shell.$sidebarView);
	const journal = useFeatureState(workspace.$journal);
	const openPath = useFeatureState(workspace.$openPath);

	// Opening a page, from a tab, a link or Today, scrolls its row under Pages into view once its parents expand
	React.useEffect(() => {
		const frame = requestAnimationFrame(() => {
			treeRef.current
				?.querySelector('[role="group"][aria-label="Pages"] [data-active]')
				?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		});
		return () => cancelAnimationFrame(frame);
	}, [openPath, tree]);
	// The pages stay mounted while Changes shows, so folders keep their expanded state
	const pagesClass = view !== 'pages' && 'hidden';
	useFeatureState(shell.$unversionedSince);
	const isVersionOverdue = shell.isVersionOverdue(useNow(30_000));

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
				{/* Changes take the whole sidebar, so the workspace menu and the footer step aside */}
				<div className={cn('flex flex-col gap-px px-2 pb-1', pagesClass)}>
					<WorkspaceMenu shell={shell} onSwitch={onSwitch} onClose={onClose} />
				</div>
				<div className={cn('flex flex-col gap-px px-2 pb-1', pagesClass)}>
					<NavRow
						icon={Search}
						label="Search"
						shortcut="⌘K"
						onClick={() => shell.$isPaletteOpen.set(true)}
					/>
					{/* Like Notion, the fixed rows are Search and what the workspace sets up; Favorites hold the rest */}
					{journal.daily != null ? (
						<NavRow
							icon={Sun}
							label="Today"
							shortcut="⌘J"
							onClick={() => void workspace.openToday()}
						/>
					) : null}
				</div>

				<div
					ref={treeRef}
					{...treeEdges}
					className={cn(
						'scroll-fade-y flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2',
						pagesClass
					)}
				>
					<OverdueContext value={isVersionOverdue}>
						<Favorites />
						<SidebarSection
							label="Pages"
							className="mt-3"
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
								<TreeItem key={node.path} node={node} depth={0} />
							))}
						</div>
					</OverdueContext>
				</div>
				{view !== 'pages' ? (
					<ReviewSidebar view={view} onBack={() => shell.showView('pages')} />
				) : null}

				{view === 'pages' ? <StatusFooter shell={shell} /> : null}
			</div>
			{isOpen ? (
				<ResizeRail
					label="Resize sidebar"
					width={width}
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

const NavRow: React.FC<TNavRowProps> = (props) => {
	const { icon: Icon, label, shortcut, onClick } = props;
	return (
		<SidebarRow onClick={onClick}>
			<Icon />
			<span className="flex-1 truncate">{label}</span>
			{shortcut != null ? (
				<Kbd
					variant="chip"
					className="ml-auto opacity-0 transition-opacity duration-100 group-hover/row:opacity-100 group-focus-visible/row:opacity-100"
				>
					{shortcut}
				</Kbd>
			) : null}
		</SidebarRow>
	);
};

interface TNavRowProps {
	icon: React.FC<{ className?: string }>;
	label: string;
	shortcut?: string;
	onClick: () => void;
}

/** The workspace's menu, also where syncing lives while it needs nothing from the person */
const WorkspaceMenu: React.FC<TWorkspaceMenuProps> = (props) => {
	const { shell, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const syncView = useSyncView();
	const [branches, setBranches] = React.useState<string[]>([]);
	return (
		<Menu
			onOpenChange={(isOpen) => {
				if (isOpen) {
					void workspace.versions.branches().then(setBranches, () => setBranches([]));
				}
			}}
		>
			<MenuTrigger render={<SidebarRow className="text-foreground mb-1" />}>
				<Avatar name={workspace.info.name} size="xs" className="-ml-px" />
				<span className="flex-1 truncate">{workspace.info.name}</span>
				<ChevronDown className="text-muted-foreground-3 size-(--icon-xs)" />
			</MenuTrigger>
			<MenuContent className="w-60">
				<MenuItem onClick={onSwitch}>Open another workspace…</MenuItem>
				{isNative ? (
					<MenuItem onClick={() => void revealInFinder(workspace.root)}>Reveal in Finder</MenuItem>
				) : null}
				<MenuItem onClick={() => shell.$isConnectOpen.set(true)}>Connect an agent…</MenuItem>
				<MenuItem onClick={() => void importFromNotion(workspace)}>Import from Notion…</MenuItem>
				<MenuSeparator />
				<MenuItem onClick={() => shell.showView('changes')}>
					Changes and history
					<MenuShortcut>⇧⌘G</MenuShortcut>
				</MenuItem>
				{syncView == null ? (
					<MenuItem onClick={() => shell.$isBackupOpen.set(true)}>Back up…</MenuItem>
				) : (
					<MenuItem onClick={() => void workspace.versions.sync()}>
						Sync now
						<span
							title={syncView.detail}
							className={cn(
								'ml-auto truncate pl-3 text-xs',
								syncView.isTrouble ? 'text-destructive' : 'text-muted-foreground-2'
							)}
						>
							{syncView.label}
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
	if (!nodes.length) {
		return null;
	}
	return (
		<>
			<SidebarSection label="Favorites" className="mt-3" />
			<div role="group" aria-label="Favorites" className="flex flex-col gap-px">
				{nodes.map((node) => (
					<TreeItem key={node.path} node={node} depth={0} />
				))}
			</div>
		</>
	);
};

/** Whether your edits have waited long enough for the footer to say "Not in a version yet" */
const OverdueContext = React.createContext(false);

const TreeItem: React.FC<TTreeItemProps> = (props) => {
	const { node, depth } = props;
	const workspace = useWorkspace();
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
	const isSuggested = useCompute(
		workspace.versions.$pendingSuggestions,
		(list) =>
			list.some((s) => s.file.path === node.path || s.file.path.startsWith(`${node.path}/`)),
		[node.path]
	);
	// The footer's words for each dot: "to review", and "Not in a version yet" once your edits have waited
	const isVersionOverdue = React.use(OverdueContext);
	const dot =
		marker === 'outside' || isSuggested
			? 'review'
			: marker === 'yours' && isVersionOverdue
				? 'yours'
				: null;
	// The folder holding this row's children: its own path, or a page's folder of subpages
	const holder = node.kind === 'page' ? (node.companion ?? null) : node.path;
	const holdsOpenPage = useCompute(
		workspace.$openPath,
		(p) => holder != null && p != null && p.startsWith(`${holder}/`),
		[holder]
	);
	const [isExpanded, setIsExpanded] = React.useState(() => holdsOpenPage);
	// Opening a page inside, from a link or search, reveals it like Notion's sidebar does
	const [revealedFor, setRevealedFor] = React.useState(holdsOpenPage);
	if (holdsOpenPage !== revealedFor) {
		setRevealedFor(holdsOpenPage);
		if (holdsOpenPage) {
			setIsExpanded(true);
		}
	}
	const [isRenaming, setIsRenaming] = React.useState(false);
	const isFolder = node.kind === 'folder';
	// Any page can hold subpages, kept in the folder of the same name next to it
	const childFolder =
		node.kind === 'page' ? (node.companion ?? node.path.replace(/\.md$/i, '')) : node.path;
	const canHoldPages = node.kind !== 'database';
	const canExpand = isFolder || node.children.length > 0;
	// Journal and review pages are named by their date
	const canRename = node.kind === 'page' && pageTitle(node.path) === baseName(node.path);
	const ownIcon = usePageIcon(node.path);
	const companionIcon = usePageIcon(node.companion);
	// The folders Today and the weekly review use show calendars
	const journalKind = useCompute(
		workspace.$journal,
		(journal) =>
			journal.daily === node.path ? 'daily' : journal.weekly === node.path ? 'weekly' : null,
		[node.path]
	);
	const isFavorite = useCompute(workspace.$favorites, (list) => list.includes(node.path), [
		node.path
	]);
	const Icon =
		node.kind === 'database'
			? Table2
			: node.kind === 'page'
				? FileText
				: journalKind === 'daily'
					? CalendarDays
					: journalKind === 'weekly'
						? CalendarRange
						: Folder;

	// MARK: - Actions

	// A plain folder opens as a list of its pages and shows them in the tree too
	const open = (target: TOpenTarget): void => {
		if (isFolder && target === 'current-tab') {
			setIsExpanded(true);
		}
		workspace.open(node.path, target);
	};

	const newPageInside = (): void => {
		setIsExpanded(true);
		void workspace.createPage(childFolder);
	};

	const actions: TTreeAction[] = [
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
						run: () => void revealInFinder(`${workspace.root}/${node.path}`)
					}
				]
			: []),
		{
			label: 'Delete',
			icon: Trash2,
			run: () => void deleteWithUndo(workspace, node),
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

	return (
		<>
			<SidebarRow
				render={<div role="button" tabIndex={0} aria-label={node.title} />}
				isActive={isActive}
				onClick={(e: React.MouseEvent) => {
					if (e.button === 0 && !isRenaming) {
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
				className="pr-1"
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
								void workspace.rename(node.path, title).catch(console.error);
							}
						}}
					/>
				) : (
					<span
						className={cn(
							'min-w-0 flex-1 truncate',
							node.path === TEMPLATE_FOLDER && 'text-muted-foreground-2'
						)}
					>
						{node.title}
					</span>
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
			{canExpand && isExpanded
				? node.children.map((child) => <TreeItem key={child.path} node={child} depth={depth + 1} />)
				: null}
		</>
	);
};

interface TTreeItemProps {
	node: TTreeNode;
	depth: number;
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
