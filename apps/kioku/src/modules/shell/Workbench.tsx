import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Card, EmptyState, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { CardContentContext } from '../database';
import { OpenSettingContext, PAGE_RENDER } from '../page';
import { DiscardAllDialog, PageRenderContext, ReviewView, useReviewItems } from '../source-control';
import { reviewPlace, useWorkspace } from '../workspace';
import { ConnectAgentDialog } from './agents/ConnectAgentDialog';
import type { THomeActions, THomeHere } from './home/Home';
import { ImportDialog } from './import/ImportDialog';
import { MoveDialog } from './page-menu/MoveDialog';
import { CommandPalette } from './palette/CommandPalette';
import { WindowPalette } from './palette/WindowPalette';
import { WorkspacePalette } from './palette/WorkspacePalette';
import { RowPeek } from './RowPeek';
import { WorkspaceSettingsView } from './settings/WorkspaceSettings';
import { ShellCx } from './ShellCx';
import { Sidebar } from './sidebar/Sidebar';
import { TabPanes } from './TabPanes';
import { TabStrip } from './TabStrip';
import type { WindowCx } from './window/WindowCx';
import { WindowPlaces } from './window/WindowPlaces';

/**
 * The open workspace, framed as a desktop app: the tab strip and the sidebar on the window background, and the current
 * tab's card, an inset panel with its page, database or review, and a page in the side peek docked in it beside them
 */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { window: place, isImportPending, onImportShown, onImportNew, home, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(
		() => new ShellCx(workspace, place, onClose),
		[workspace, place, onClose]
	);
	const review = useFeatureState(workspace.tabs.$review);
	const mode = useFeatureState(workspace.tabs.$mode);
	const settingsSection = useFeatureState(workspace.tabs.$settingsSection);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const shown = useFeatureState(place.$place);
	const isAway = shown !== 'workspace';
	const workspaceName = useFeatureState(workspace.tree.$name);
	const sidebarWidth = useFeatureState(shell.$sidebarWidth);
	const [card, setCard] = React.useState<HTMLDivElement | null>(null);
	const openSetting = React.useCallback((id: string) => shell.openSetting(id), [shell]);
	const here = React.useMemo(
		(): THomeHere => ({
			path: workspace.root,
			flush: () => workspace.openPages.flushBelow(''),
			onReturn: () => place.showWorkspace(),
			onOpenPage: (page) => {
				workspace.tabs.open(page);
				place.showWorkspace();
			},
			onOpenSettings: () => {
				shell.openSettings('workspace');
				place.showWorkspace();
			}
		}),
		[workspace, place, shell]
	);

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
		<WorkspaceSettingsView shell={shell} section={settingsSection} />
	) : mode === 'versions' ? (
		<VersionsEmpty />
	) : null;
	return (
		// A gallery's cards draw their pages' start through the page's renderer, wherever a database shows, and a page's
		// links to a setting go to it in the place of its scope
		<CardContentContext value={PAGE_RENDER.markdown}>
			<OpenSettingContext value={openSetting}>
				<div className="bg-base-300 flex h-full flex-col">
					{/* Home and Kioku settings are places of the whole window, so their band takes the tab strip's place */}
					{isAway ? null : <TabStrip shell={shell} />}
					<WindowPlaces
						window={place}
						home={home}
						workspaceName={workspaceName}
						sidebarWidth={sidebarWidth}
						here={here}
					/>
					{/* The workspace stays as it is under Home and Kioku settings, so going back to it is instant */}
					<div hidden={isAway} className="flex min-h-0 flex-1">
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
									{/* What shows over the Pages tabs, in an element of its own, which lays out as its children */}
									{review != null || modeView != null ? (
										<div className="contents">
											{review != null ? (
												// A review draws its own header, with its actions on the right
												<PageRenderContext value={PAGE_RENDER}>
													<ReviewView key={reviewPlace(review)} target={review} />
												</PageRenderContext>
											) : (
												modeView
											)}
										</div>
									) : null}
									{/* The Pages tabs stay mounted under Versions, Settings and a review too */}
									<TabPanes shell={shell} isShown={!isReview && modeView == null} />
								</div>
								{isReview || modeView != null ? null : <RowPeek shell={shell} card={card} />}
							</Card>
						</main>
					</div>
					{/* Above the workspaces, ⌘K finds what Home does; anywhere else, the workspace's */}
					<CommandPalette window={place}>
						{(close) =>
							shown === 'home' ? (
								<WindowPalette window={place} home={home} here={here} close={close} />
							) : (
								<WorkspacePalette shell={shell} close={close} />
							)
						}
					</CommandPalette>
					<DiscardFromSearch shell={shell} />
					<ConnectAgentDialog shell={shell} />
					<ImportDialog shell={shell} onImportNew={onImportNew} />
					<MoveDialog />
				</div>
			</OpenSettingContext>
		</CardContentContext>
	);
};

interface TWorkbenchProps {
	/** The window, whose places Home and Kioku settings show over the workspace */
	window: WindowCx;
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

/** Discard all's confirm, asked for from ⌘K */
const DiscardFromSearch: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const items = useReviewItems();
	const isOpen = useFeatureState(shell.$isDiscardOpen);
	return (
		<DiscardAllDialog
			items={items}
			open={isOpen}
			onOpenChange={(open) => shell.$isDiscardOpen.set(open)}
		/>
	);
};

/** The Versions tab while nothing is chosen in its sidebar */
const VersionsEmpty: React.FC = () => {
	return (
		<div className="flex min-w-0 flex-1 flex-col">
			<WindowHeader className="pr-1.5 pl-4">
				<span className="text-base-content truncate px-1 text-sm">Versions</span>
			</WindowHeader>
			<EmptyState
				variant="pane"
				title="Choose a change or a version in the sidebar to see it here."
			/>
		</div>
	);
};
