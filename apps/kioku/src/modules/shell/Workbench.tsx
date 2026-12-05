import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { Card, EmptyState, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { DatabasePage, PAGE_RENDER, PageView } from '../page';
import { PageRenderContext, ReviewView } from '../source-control';
import { findNode, reviewPlace, useWorkspace, type TabsCx } from '../workspace';
import { ConnectAgentDialog } from './agents/ConnectAgentDialog';
import { FolderView } from './FolderView';
import { Home, type THomeActions } from './home/Home';
import { HomeBand } from './home/HomeWindow';
import { ImportDialog } from './import/ImportDialog';
import { NewTab } from './NewTab';
import { MoveDialog } from './page-menu/MoveDialog';
import { DATABASE_VIEWS, PAGE_VIEWS, PagePane } from './PagePane';
import { CommandPalette } from './palette/CommandPalette';
import { RowPeek } from './RowPeek';
import { SettingsView } from './settings/SettingsView';
import { ShellCx } from './ShellCx';
import { Sidebar } from './sidebar/Sidebar';
import { TabStrip } from './TabStrip';
import { Breadcrumb, LockedBadge, PageActions } from './TopBar';

/**
 * The open workspace, framed as a desktop app: the tab strip and the sidebar on the window background, and the current
 * tab's card, an inset panel with its page, database or review, and a page in the side peek docked in it beside them
 */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { isImportPending, onImportShown, onImportNew, home, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace, onClose), [workspace, onClose]);
	const openPath = useFeatureState(workspace.tabs.$path);
	const review = useFeatureState(workspace.tabs.$review);
	const mode = useFeatureState(workspace.tabs.$mode);
	const settingsSection = useFeatureState(workspace.tabs.$settingsSection);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const isHomeShown = useFeatureState(shell.$isHomeShown);
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const [card, setCard] = React.useState<HTMLDivElement | null>(null);
	const treeKind = useCompute(
		workspace.tree.$tree,
		(tree) => (openPath == null ? null : (findNode(tree, openPath)?.kind ?? null)),
		[openPath]
	);
	// A database inside a row's folder of subpages isn't in the sidebar's tree, which shows rows in their table, but
	// opens as a database all the same, such as one made by `/database` in a row
	const isNestedDatabase = useCompute(
		workspace.tree.$files,
		() =>
			openPath != null && treeKind == null && workspace.tree.entry(openPath)?.kind === 'database',
		[openPath, treeKind]
	);
	const openKind = isNestedDatabase ? 'database' : treeKind;

	React.useEffect(() => shell.mount(), [shell]);
	React.useEffect(() => {
		if (isImportPending) {
			shell.$isImportOpen.set(true);
			onImportShown();
		}
	}, [shell, isImportPending, onImportShown]);
	const isReview = review != null;
	// Versions and Settings fill the card with their own header, as a review does
	const modeView = isReview ? null : mode === 'settings' && settingsSection != null ? (
		<SettingsView shell={shell} section={settingsSection} />
	) : mode === 'versions' ? (
		<VersionsEmpty />
	) : null;
	const isDatabase = openKind === 'database';
	const isPage = openKind === 'page' || workspace.tree.isPage(openPath);
	const isFolder = openKind === 'folder';
	const shownPath = review == null && (isPage || isDatabase || isFolder) ? openPath : null;
	// By who the page is, which a rename keeps, so renaming it never scrolls it
	useReturnScroll(
		scrollRef,
		workspace.tabs,
		shownPath == null ? null : workspace.paths.pageKey(shownPath)
	);
	const hasPanel = shownPath != null && !isFolder;
	return (
		<div className="bg-base-300 flex h-full flex-col">
			{/* Home is a place of the whole window, so its band takes the tab strip's place */}
			{isHomeShown ? <HomeBand onBack={() => shell.hideHome()} /> : <TabStrip shell={shell} />}

			{isHomeShown ? (
				<main className="flex min-h-0 flex-1 px-2 pb-2">
					<Home
						home={home}
						here={{
							path: workspace.root,
							flush: () => workspace.openPages.flushBelow(''),
							onReturn: () => shell.hideHome(),
							onOpenPage: (page) => {
								workspace.tabs.open(page);
								shell.hideHome();
							}
						}}
					/>
				</main>
			) : null}
			{/* The workspace stays as it is under Home, so going back to it is instant */}
			<div hidden={isHomeShown} className="flex min-h-0 flex-1">
				<Sidebar
					shell={shell}
					recent={home.workspaces.filter((path) => path !== workspace.root)}
					onOpen={home.onOpen}
					onSwitch={home.onOpenFolder}
				/>
				<main className={cn('isolate flex min-w-0 flex-1 pr-2 pb-2', !isSidebarOpen && 'pl-2')}>
					{/* The tab's card: the tab's pane and the side peek docked beside it behind a separator, part of the tab */}
					<Card ref={setCard} variant="panel" className="relative min-w-0 flex-1 flex-row">
						<div data-tab-pane className="@container relative flex min-w-0 flex-1 flex-col">
							{review != null ? (
								// A review draws its own header, with its actions on the right
								<PageRenderContext value={PAGE_RENDER}>
									<ReviewView key={reviewPlace(review)} target={review} />
								</PageRenderContext>
							) : modeView != null ? (
								modeView
							) : (
								<PagePane
									shell={shell}
									pane="tab"
									scrollRef={scrollRef}
									header={
										<WindowHeader
											className="pr-1.5 pl-4"
											trailing={
												shownPath != null && !isFolder ? (
													<PageActions path={shownPath} shell={shell} />
												) : null
											}
										>
											{shownPath != null ? (
												<>
													<Breadcrumb path={shownPath} />
													<LockedBadge path={shownPath} />
												</>
											) : null}
										</WindowHeader>
									}
									panel={
										hasPanel && shownPath != null
											? { path: shownPath, views: isDatabase ? DATABASE_VIEWS : PAGE_VIEWS }
											: null
									}
									isPage={isPage && !isDatabase && !isFolder}
								>
									{(panel) =>
										isDatabase && openPath != null ? (
											<DatabasePage key={openPath} folder={openPath} panel={panel} />
										) : isFolder && openPath != null ? (
											<FolderView key={openPath} folder={openPath} />
										) : isPage && openPath != null ? (
											<PageView
												// Kept as the page's title renames it, so typing goes on in the same editor
												key={workspace.paths.pageKey(openPath)}
												path={openPath}
												canEditAsMarkdown
												panel={panel}
											/>
										) : (
											<NewTab shell={shell} />
										)
									}
								</PagePane>
							)}
						</div>
						{isReview || modeView != null ? null : <RowPeek shell={shell} card={card} />}
					</Card>
				</main>
			</div>
			<CommandPalette shell={shell} />
			<ConnectAgentDialog shell={shell} />
			<ImportDialog shell={shell} onImportNew={onImportNew} />
			<MoveDialog shell={shell} />
		</div>
	);
};

interface TWorkbenchProps {
	/** Opens the import dialog, for a workspace made to import into */
	isImportPending: boolean;
	onImportShown: () => void;
	/** Chooses a folder for a new workspace to import from Notion into, from the import dialog */
	onImportNew: () => void;
	/** What Home starts, opens and forgets, see `Home` */
	home: THomeActions;
	/** Closes the workspace for Home, from the File menu and ⌘K; the same function while the workspace is open */
	onClose: () => void;
}

/**
 * Keeps how far each page of the tab is scrolled, and scrolls a page Back or Forward returned to where it was left,
 * as Notion does; a page opened another way starts at its top. The page reads its file and draws its blocks after it
 * shows, so the offset is set again each frame as the page grows, until it holds or the person scrolls. `shown` is
 * the page shown, by its key.
 */
function useReturnScroll(
	ref: React.RefObject<HTMLElement | null>,
	tabs: TabsCx,
	shown: string | null
): void {
	React.useEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const keep = (): void => tabs.keepScroll(element.scrollTop);
		element.addEventListener('scroll', keep, { passive: true });
		return () => element.removeEventListener('scroll', keep);
	}, [ref, tabs]);

	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null || shown == null) {
			return;
		}
		const top = tabs.takeReturnScroll();
		if (top == null) {
			element.scrollTop = 0;
			return;
		}
		const until = performance.now() + RETURN_SCROLL_MS;
		let frame = 0;
		const listening = new AbortController();
		const stop = (): void => {
			window.cancelAnimationFrame(frame);
			listening.abort();
		};
		// Each frame until the page is tall enough to hold the offset
		const apply = (): void => {
			element.scrollTop = top;
			if (Math.abs(element.scrollTop - top) < 1 || performance.now() > until) {
				stop();
			} else {
				frame = window.requestAnimationFrame(apply);
			}
		};
		for (const type of PERSON_SCROLLS) {
			element.addEventListener(type, stop, { passive: true, signal: listening.signal });
		}
		apply();
		return stop;
	}, [ref, tabs, shown]);
}

// How long a page returned to may take to grow to where it was scrolled
const RETURN_SCROLL_MS = 3000;
// What the person does to scroll, which ends putting the page back where it was
const PERSON_SCROLLS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;

/** The Versions tab while nothing is chosen in its sidebar */
const VersionsEmpty: React.FC = () => {
	return (
		<div className="flex min-w-0 flex-1 flex-col">
			<WindowHeader className="pr-1.5 pl-4">
				<span className="text-base-content truncate px-1 text-sm">Versions</span>
			</WindowHeader>
			<EmptyState
				title="Choose a change or a version in the sidebar to see it here."
				className="mx-auto max-w-xs pt-24"
			/>
		</div>
	);
};
