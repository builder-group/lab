import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { Card, EmptyState, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { DatabasePage, PageHeader, PagePart, PageView } from '../page';
import {
	PageRenderContext,
	ReviewCrumbContext,
	ReviewView,
	type TPageRender
} from '../source-control';
import { findNode, reviewPlace, useWorkspace } from '../workspace';
import { CommandPalette } from './CommandPalette';
import { ConnectAgentDialog } from './ConnectAgentDialog';
import { FolderView } from './FolderView';
import { ImportDialog } from './ImportDialog';
import { MoveDialog } from './MoveDialog';
import { NewTab } from './NewTab';
import { PagePanelFrame } from './PagePanelFrame';
import { hasRoomBesidePeek, RowPeek } from './RowPeek';
import { SettingsView } from './SettingsView';
import { ShellCx } from './ShellCx';
import { Sidebar } from './Sidebar';
import { TabStrip } from './TabStrip';
import { Breadcrumb, LockedBadge, PageActions } from './TopBar';

/**
 * The open workspace, framed like Capy: the tab strip and the sidebar on the window background, the current tab's
 * page, database or review in an inset panel, and a page in the side peek in a panel of its own beside it
 */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { isImportPending, onImportShown, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace), [workspace]);
	const openPath = useFeatureState(workspace.$openPath);
	const review = useFeatureState(workspace.$openReview);
	const mode = useFeatureState(workspace.tabs.$mode);
	const settingsSection = useFeatureState(workspace.tabs.$settingsSection);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const isDesignOpen = useFeatureState(shell.$isDesignOpen);
	const pagePanel = useFeatureState(shell.$pagePanel);
	const historyFocus = useFeatureState(shell.$historyFocus);
	const peek = useFeatureState(workspace.$peek);
	const [panelSlot, setPanelSlot] = React.useState<HTMLElement | null>(null);
	const mainRef = React.useRef<HTMLElement>(null);
	const openKind = useCompute(
		workspace.$tree,
		(tree) => (openPath == null ? null : (findNode(tree, openPath)?.kind ?? null)),
		[openPath]
	);

	React.useEffect(() => shell.mount(), [shell]);
	React.useEffect(() => {
		if (isImportPending) {
			shell.$isImportOpen.set(true);
			onImportShown();
		}
	}, [shell, isImportPending, onImportShown]);
	// Opening a page leaves the gallery
	React.useEffect(
		() => workspace.$openPath.listen(() => shell.$isDesignOpen.set(false)),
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
	const isPage = openPath?.endsWith('.md') === true;
	const isFolder = openKind === 'folder';
	const shownPath =
		!isDesignOpen && review == null && (isPage || isDatabase || isFolder) ? openPath : null;
	// The page panel shows beside the side peek where the window holds both at their smallest; in a narrower one it
	// folds away while the peek shows and comes back as it closes
	useRoomBesidePeek(mainRef, shell, pagePanel.width);
	const hasRoom = useFeatureState(shell.$hasRoomBesidePeek);
	const hasPanel = isPage && !isDesignOpen && review == null;
	const isPanelShown = hasPanel && pagePanel.isOpen && (peek?.mode !== 'side_peek' || hasRoom);
	return (
		<div className="bg-chrome flex h-full flex-col">
			<TabStrip shell={shell} />
			<div className="flex min-h-0 flex-1">
				<Sidebar shell={shell} onSwitch={onSwitch} onClose={onClose} />
				<main
					ref={mainRef}
					className={cn('isolate flex min-w-0 flex-1 pr-2 pb-2', !isSidebarOpen && 'pl-2')}
				>
					<Card
						variant="panel"
						className={cn('@container relative min-w-0 flex-1', !isReview && 'flex-row')}
					>
						{review != null && isReview ? (
							// A review draws its own header, with its actions on the right
							<ReviewCrumbContext value={renderReviewCrumb}>
								<PageRenderContext value={PAGE_RENDER}>
									<ReviewView key={reviewPlace(review)} target={review} />
								</PageRenderContext>
							</ReviewCrumbContext>
						) : modeView != null ? (
							modeView
						) : (
							<>
								<div className="flex min-w-0 flex-1 flex-col">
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
												key={openPath}
												path={openPath}
												canEditAsMarkdown
												panel={
													isPanelShown && panelSlot != null
														? { element: panelSlot, view: pagePanel.view, historyFocus }
														: null
												}
											/>
										) : (
											<NewTab shell={shell} />
										)}
									</div>
								</div>
								{hasPanel ? (
									<PagePanelFrame shell={shell} isShown={isPanelShown} onSlot={setPanelSlot} />
								) : null}
							</>
						)}
					</Card>
					{isReview || modeView != null ? null : (
						<RowPeek reserved={isPanelShown ? pagePanel.width : 0} />
					)}
				</main>
			</div>
			<CommandPalette shell={shell} />
			<ConnectAgentDialog shell={shell} />
			<ImportDialog shell={shell} />
			<MoveDialog shell={shell} />
		</div>
	);
};

interface TWorkbenchProps {
	/** Opens the import dialog, for a workspace made to import into */
	isImportPending: boolean;
	onImportShown: () => void;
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

/** A review's crumbs, the page's own with the page opening it, then what the review shows */
function renderReviewCrumb(path: string | null, label: string): React.ReactNode {
	return path == null ? null : <Breadcrumb path={path} trailing={label} />;
}

/** A review shows a page as the page does: its header read-only, and its blocks through the page's own renderer */
const PAGE_RENDER: TPageRender = {
	header: (path, icon, title) => (
		<PageHeader owner={path} icon={icon} hasCover={false} readOnly onSet={() => {}}>
			{title}
		</PageHeader>
	),
	markdown: (path, markdown, before) => (
		<PagePart key={`${before}\u0000${markdown}`} path={path} markdown={markdown} before={before} />
	)
};

/** The Versions tab while nothing is chosen in its sidebar */
const VersionsHome: React.FC = () => {
	return (
		<div className="flex min-w-0 flex-1 flex-col">
			<WindowHeader className="pr-1.5 pl-4">
				<span className="text-foreground truncate px-1 text-sm">Versions</span>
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
