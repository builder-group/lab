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
	MenuSeparator,
	MenuTrigger,
	ResizeRail,
	SegmentedControl,
	SidebarRow,
	SidebarSection,
	toasts
} from '@/components';
import { isNative, revealInFinder, showContextMenu, type TContextMenuItem } from '@/environment';
import { BUILD, cn, useScrollEdges } from '@/lib';
import { ReviewSidebar, toReviewCount, useReviewGroups } from '../review';
import {
	baseName,
	IconGlyph,
	JOURNAL_FOLDER,
	openTargetOf,
	pageTitle,
	REVIEW_FOLDER,
	TEMPLATE_FOLDER,
	tryOrTell,
	usePageIcon,
	useWorkspace,
	type TOpenTarget,
	type TTreeNode
} from '../workspace';
import { importFromNotion } from './import-notion';
import { deleteWithUndo, nodeOf } from './page-actions';
import { SIDEBAR_WIDTH, type ShellCx, type TSidebarView } from './ShellCx';
import { SyncButton } from './SyncButton';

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
	// The pages stay mounted while Changes shows, so folders keep their expanded state
	const pagesClass = view !== 'pages' && 'hidden';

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
				<div className="flex flex-col gap-px px-2 pb-1">
					<WorkspaceMenu
						onSwitch={onSwitch}
						onConnect={() => shell.$isConnectOpen.set(true)}
						onClose={onClose}
					/>
					<ViewSwitch view={view} onView={(next) => shell.showView(next)} />
				</div>
				<div className={cn('flex flex-col gap-px px-2 pb-1', pagesClass)}>
					<NavRow
						icon={Search}
						label="Search"
						shortcut="⌘K"
						onClick={() => shell.$isPaletteOpen.set(true)}
					/>
					<NavRow
						icon={Sun}
						label="Today"
						shortcut="⌘J"
						onClick={() => void workspace.openToday()}
					/>
					<NavRow
						icon={CalendarRange}
						label="Weekly review"
						onClick={() => void workspace.openWeeklyReview()}
					/>
				</div>

				<div
					ref={treeRef}
					{...treeEdges}
					className={cn(
						'scroll-fade-y flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2',
						pagesClass
					)}
				>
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
				</div>
				{view !== 'pages' ? (
					<ReviewSidebar view={view} onView={(next) => shell.showView(next)} />
				) : null}

				<footer className="border-border-1 flex shrink-0 flex-col gap-px border-t-[0.5px] p-2">
					<ChangesButton shell={shell} />
					<SyncButton />
				</footer>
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

/** Switches the sidebar between the pages and the changes, like VS Code's activity bar */
const ViewSwitch: React.FC<{ view: TSidebarView; onView: (view: TSidebarView) => void }> = (
	props
) => {
	const { view, onView } = props;
	const count = toReviewCount(useReviewGroups());
	return (
		<SegmentedControl
			value={view === 'pages' ? 'pages' : 'changes'}
			onValueChange={(next) => onView(next === 'pages' ? 'pages' : 'changes')}
			options={[
				{ value: 'pages', label: 'Pages' },
				{ value: 'changes', label: count > 0 ? `Changes · ${count}` : 'Changes' }
			]}
			className="mt-1 mb-1 w-full [&>button]:flex-1"
		/>
	);
};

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

const WorkspaceMenu: React.FC<TWorkspaceMenuProps> = (props) => {
	const { onSwitch, onConnect, onClose } = props;
	const workspace = useWorkspace();
	return (
		<Menu>
			<MenuTrigger render={<SidebarRow className="text-foreground mb-1" />}>
				<Avatar name={workspace.info.name} size="xs" className="-ml-px" />
				<span className="flex-1 truncate">{workspace.info.name}</span>
				<ChevronDown className="text-muted-foreground-3 size-(--icon-xs)" />
			</MenuTrigger>
			<MenuContent className="w-56">
				<MenuItem onClick={onSwitch}>Open another workspace…</MenuItem>
				{isNative ? (
					<MenuItem onClick={() => void revealInFinder(workspace.root)}>Reveal in Finder</MenuItem>
				) : null}
				<MenuItem onClick={onConnect}>Connect an agent…</MenuItem>
				<MenuItem onClick={() => void importFromNotion(workspace)}>Import from Notion…</MenuItem>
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

interface TWorkspaceMenuProps {
	onSwitch: () => void;
	onConnect: () => void;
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

const FOLDER_ICONS: Record<string, React.FC<{ className?: string }>> = {
	[JOURNAL_FOLDER]: CalendarDays,
	[REVIEW_FOLDER]: CalendarRange
};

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
	// The folder holding this row's children: its own path, or a page's folder of subpages
	const holder = node.kind === 'page' ? (node.companion ?? null) : node.path;
	const holdsOpenPage = useCompute(
		workspace.$openPath,
		(p) => holder != null && p != null && p.startsWith(`${holder}/`),
		[holder]
	);
	const [isExpanded, setIsExpanded] = React.useState(
		() => node.path === JOURNAL_FOLDER || holdsOpenPage
	);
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
	const isFavorite = useCompute(workspace.$favorites, (list) => list.includes(node.path), [
		node.path
	]);
	const Icon =
		node.kind === 'database'
			? Table2
			: node.kind === 'page'
				? FileText
				: (FOLDER_ICONS[node.path] ?? Folder);

	// MARK: - Actions

	const open = (target: TOpenTarget): void => {
		if (isFolder) {
			setIsExpanded(!isExpanded);
			return;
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
					if (e.button === 1 && !isFolder && !isRenaming) {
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
				{marker != null || isSuggested ? (
					<span
						className={cn(
							'mr-1 size-1.5 shrink-0 rounded-full group-hover/row:hidden group-has-[[data-popup-open]]/row:hidden',
							marker === 'outside' || isSuggested ? 'bg-attention' : 'bg-muted-foreground-3'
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

/** Says what waits for review or isn't in a version yet, and switches the sidebar to the changes */
const ChangesButton: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const groups = useReviewGroups();
	const view = useFeatureState(shell.$sidebarView);
	const toReview = toReviewCount(groups);
	const unsaved = groups.find((g) => g.kind === 'yours')?.items.length ?? 0;
	const unsavedWords = `${unsaved} ${unsaved === 1 ? 'edit' : 'edits'} not in a version`;
	const label =
		toReview > 0
			? `${toReview} to review${unsaved > 0 ? ` · ${unsaved} unsaved` : ''}`
			: unsaved > 0
				? unsavedWords
				: 'All saved in versions';
	const isShowingChanges = view !== 'pages';
	return (
		<SidebarRow
			isActive={isShowingChanges}
			onClick={() => shell.showView(isShowingChanges ? 'pages' : 'changes')}
			className={cn(toReview > 0 && 'text-foreground')}
		>
			<span className="flex size-3.5 shrink-0 items-center justify-center">
				<span
					className={cn(
						'size-1.5 rounded-full',
						toReview > 0 ? 'bg-attention' : unsaved > 0 ? 'bg-primary' : 'bg-success'
					)}
				/>
			</span>
			<span className="flex-1 truncate">{label}</span>
			<Kbd
				variant="chip"
				className="opacity-0 transition-opacity duration-100 group-hover/row:opacity-100"
			>
				⇧⌘G
			</Kbd>
		</SidebarRow>
	);
};
