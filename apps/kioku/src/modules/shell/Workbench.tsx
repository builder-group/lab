import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { Card, EmptyState, FloatingBarHost, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { DatabasePage, PAGE_RENDER, PageView } from '../page';
import { PageRenderContext, ReviewView } from '../source-control';
import { findNode, reviewPlace, useWorkspace, type TabsCx } from '../workspace';
import { ConnectAgentDialog } from './agents/ConnectAgentDialog';
import { FolderView } from './FolderView';
import { ImportDialog } from './import/ImportDialog';
import { NewTab } from './NewTab';
import { MoveDialog } from './page-menu/MoveDialog';
import { PagePanelFrame } from './PagePanelFrame';
import { CommandPalette } from './palette/CommandPalette';
import { hasRoomBesidePeek, RowPeek } from './RowPeek';
import { SettingsView } from './settings/SettingsView';
import { ShellCx } from './ShellCx';
import { Sidebar } from './sidebar/Sidebar';
import { TabStrip } from './TabStrip';
import { Breadcrumb, LockedBadge, PageActions } from './TopBar';

/**
 * The open workspace, framed as a desktop app: the tab strip and the sidebar on the window background, the current tab's
 * page, database or review in an inset panel, and a page in the side peek in a panel of its own beside it
 */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { isImportPending, onImportShown, onImportNew, recent, onOpen, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace), [workspace]);
	const openPath = useFeatureState(workspace.tabs.$path);
	const review = useFeatureState(workspace.tabs.$review);
	const mode = useFeatureState(workspace.tabs.$mode);
	const settingsSection = useFeatureState(workspace.tabs.$settingsSection);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const isDesignOpen = useFeatureState(shell.$isDesignOpen);
	const pagePanel = useFeatureState(shell.$pagePanel);
	const historyFocus = useFeatureState(shell.$historyFocus);
	const peek = useFeatureState(workspace.$peek);
	const [panelSlot, setPanelSlot] = React.useState<HTMLElement | null>(null);
	const mainRef = React.useRef<HTMLElement>(null);
	const scrollRef = React.useRef<HTMLDivElement>(null);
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
	// Opening a page leaves the gallery
	React.useEffect(
		() => workspace.tabs.$path.listen(() => shell.$isDesignOpen.set(false)),
		[workspace, shell]
	);

	const isReview = review != null && !isDesignOpen;
	// Versions and Settings fill the card with their own header, as a review does
	const modeView =
		isDesignOpen || isReview ? null : mode === 'settings' && settingsSection != null ? (
			<SettingsView shell={shell} section={settingsSection} />
		) : mode === 'versions' ? (
			<VersionsHome />
		) : null;
	const isDatabase = openKind === 'database';
	const isPage = openKind === 'page' || workspace.isPage(openPath);
	const isFolder = openKind === 'folder';
	const shownPath =
		!isDesignOpen && review == null && (isPage || isDatabase || isFolder) ? openPath : null;
	// The page panel shows beside the side peek where the window holds both at their smallest; in a narrower one the
	// peek keeps its width and the panel opens over the page's right edge
	useRoomBesidePeek(mainRef, shell, pagePanel.width);
	// By who the page is, which a rename keeps, so renaming it never scrolls it
	useReturnScroll(
		scrollRef,
		workspace.tabs,
		shownPath == null ? null : workspace.paths.pageKey(shownPath)
	);
	const hasRoom = useFeatureState(shell.$hasRoomBesidePeek);
	const hasPanel = isPage && !isDesignOpen && review == null;
	const isPanelShown = hasPanel && pagePanel.isOpen;
	const isPanelBesidePeek = isPanelShown && peek?.mode === 'side_peek' && hasRoom;
	return (
		<div className="bg-base-300 flex h-full flex-col">
			<TabStrip shell={shell} />

			<div className="flex min-h-0 flex-1">
				<Sidebar
					shell={shell}
					recent={recent}
					onOpen={onOpen}
					onSwitch={onSwitch}
					onClose={onClose}
				/>
				<main
					ref={mainRef}
					className={cn('relative isolate flex min-w-0 flex-1 pr-2 pb-2', !isSidebarOpen && 'pl-2')}
				>
					<Card
						variant="panel"
						className={cn('@container relative min-w-0 flex-1', !isReview && 'flex-row')}
					>
						{review != null && isReview ? (
							// A review draws its own header, with its actions on the right
							<PageRenderContext value={PAGE_RENDER}>
								<ReviewView key={reviewPlace(review)} target={review} />
							</PageRenderContext>
						) : modeView != null ? (
							modeView
						) : (
							<>
								{/* Floating bars, such as a version's or selected rows', show at the column's foot */}
								<FloatingBarHost className="flex min-w-0 flex-1 flex-col">
									<WindowHeader
										className="pr-1.5 pl-4"
										trailing={
											shownPath != null && !isFolder ? (
												<PageActions
													path={shownPath}
													shell={shell}
													hasPanel={hasPanel}
													isPanelShown={isPanelShown}
												/>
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
									{/* A size container, so a database's table can run to the panel's right padding */}
									<div
										ref={scrollRef}
										data-page-scroll
										className="@container relative min-h-0 flex-1 overflow-y-auto"
									>
										{isDesignOpen && DesignGallery != null ? (
											<React.Suspense>
												<DesignGallery />
											</React.Suspense>
										) : isDatabase && openPath != null ? (
											<DatabasePage key={openPath} folder={openPath} />
										) : isFolder && openPath != null ? (
											<FolderView key={openPath} folder={openPath} />
										) : isPage && openPath != null ? (
											<PageView
												// Kept as the page's title renames it, so typing goes on in the same editor
												key={workspace.paths.pageKey(openPath)}
												path={openPath}
												canEditAsMarkdown
												panel={
													isPanelShown && panelSlot != null
														? {
																element: panelSlot,
																view: pagePanel.view,
																historyFocus:
																	historyFocus.target === 'page' ? historyFocus.count : 0
															}
														: null
												}
											/>
										) : (
											<NewTab shell={shell} />
										)}
									</div>
								</FloatingBarHost>
								{hasPanel ? (
									<PagePanelFrame
										shell={shell}
										target="page"
										isShown={isPanelShown}
										onSlot={setPanelSlot}
									/>
								) : null}
							</>
						)}
					</Card>
					{isReview || modeView != null ? null : (
						<RowPeek shell={shell} reserved={isPanelBesidePeek ? pagePanel.width : 0} />
					)}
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
	/** The other workspaces opened lately on this device, for the workspace menu */
	recent: string[];
	onOpen: (path: string) => void;
	onSwitch: () => void;
	onClose: () => void;
}

/**
 * Keeps `ShellCx.$hasRoomBesidePeek`: whether the main area, inside its padding, holds the page panel `panelWidth`
 * wide beside the side peek, followed as the window and the sidebar change it. Only a change of the answer is set, so
 * resizing never renders the open page anew.
 */
function useRoomBesidePeek(
	ref: React.RefObject<HTMLElement | null>,
	shell: ShellCx,
	panelWidth: number
): void {
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const measure = (): void => {
			const style = getComputedStyle(element);
			const width =
				element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
			const hasRoom = hasRoomBesidePeek(width, panelWidth);
			if (hasRoom !== shell.$hasRoomBesidePeek.get()) {
				shell.$hasRoomBesidePeek.set(hasRoom);
			}
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref, shell, panelWidth]);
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
const VersionsHome: React.FC = () => {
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

// Loaded on demand and left out of release builds
const DesignGallery = import.meta.env.DEV
	? React.lazy(() => import('../design').then((m) => ({ default: m.DesignGallery })))
	: null;
