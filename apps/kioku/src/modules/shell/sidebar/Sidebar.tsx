import { useFeatureState, useListener } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	DROP_LINE,
	IconButton,
	PlusIcon,
	SidebarSection,
	tryOrTell,
	useScrollEdges
} from '@/components';
import { useNow } from '@/hooks';
import { cn } from '@/lib';
import { useDatabaseSchemas } from '../../database';
import { VersionsTab } from '../../source-control';
import {
	nodeOf,
	orderName,
	PageIcon,
	parentPath,
	useIsReadOnly,
	useWorkspace
} from '../../workspace';
import { BackupBadge } from '../backup/BackupBadge';
import { WorkspaceSettingsNav } from '../settings/WorkspaceSettings';
import { SetupCard } from '../setup/SetupCard';
import type { ShellCx } from '../ShellCx';
import { BackgroundWork } from './BackgroundWork';
import { OverdueContext, PageTree, TreeContext, type TTreeContext } from './PageTree';
import { SEARCH_PLACEHOLDERS } from './search-modes';
import { SearchField } from './SearchField';
import { SidebarPanel } from './SidebarPanel';
import { SidebarTabs } from './SidebarTabs';
import { Trash } from './Trash';
import { childrenOf, useTreeDrag } from './tree-drag';
import { WorkspaceMenu } from './WorkspaceMenu';

export const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { shell, recent, onOpen, onSwitch } = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const tree = useFeatureState(workspace.tree.$tree);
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
				?.querySelector('[role="tree"][aria-label="Pages"] [data-current]')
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
	// The same value while nothing in it changes, since every row reads it: the sidebar renders again as the tree's
	// scroll edges or its drag change, and a new value would render every row with it
	const { start, wasDropped } = drag;
	const treeContext = React.useMemo<TTreeContext>(
		() => ({ shell, drag: { dragging, start, wasDropped }, schemas }),
		[shell, dragging, start, wasDropped, schemas]
	);

	return (
		<SidebarPanel frame={shell.window.sidebar}>
			{/* One layout in every mode: Notion's search on top, the mode's content, and the bar at the bottom */}
			<div className="flex shrink-0 flex-col px-2.5 pb-2">
				<SearchField
					label={SEARCH_PLACEHOLDERS[mode]}
					onClick={() => shell.window.$isPaletteOpen.set(true)}
				/>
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
								isReadOnly ? undefined : (
									<IconButton
										label="New page"
										shortcut="⌘N"
										onClick={() => void workspace.maker.createPage('')}
									>
										<PlusIcon />
									</IconButton>
								)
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
							<PageIcon path={dragging.item.node.path} />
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
					<WorkspaceSettingsNav shell={shell} section={settingsSection} />
				</div>
			) : null}

			{/* The setup row, in Pages only, above the background work and the bottom bar */}
			{mode === 'pages' && !isReadOnly ? <SetupCard shell={shell} /> : null}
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
		</SidebarPanel>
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
