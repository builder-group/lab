import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Card, EmptyState, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { CardContentContext } from '../database';
import { PAGE_RENDER } from '../page';
import { PageRenderContext, ReviewView } from '../source-control';
import { reviewPlace, useWorkspace } from '../workspace';
import { ConnectAgentDialog } from './agents/ConnectAgentDialog';
import { Home, type THomeActions } from './home/Home';
import { HomeBack, HomeBand } from './home/HomeWindow';
import { ImportDialog } from './import/ImportDialog';
import { MoveDialog } from './page-menu/MoveDialog';
import { CommandPalette } from './palette/CommandPalette';
import { RowPeek } from './RowPeek';
import { SettingsView } from './settings/SettingsView';
import { ShellCx } from './ShellCx';
import { Sidebar } from './sidebar/Sidebar';
import { TabPanes } from './TabPanes';
import { TabStrip } from './TabStrip';

/**
 * The open workspace, framed as a desktop app: the tab strip and the sidebar on the window background, and the current
 * tab's card, an inset panel with its page, database or review, and a page in the side peek docked in it beside them
 */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { isImportPending, onImportShown, onImportNew, home, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace, onClose), [workspace, onClose]);
	const review = useFeatureState(workspace.tabs.$review);
	const mode = useFeatureState(workspace.tabs.$mode);
	const settingsSection = useFeatureState(workspace.tabs.$settingsSection);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const isHomeShown = useFeatureState(shell.$isHomeShown);
	const workspaceName = useFeatureState(workspace.tree.$name);
	const [card, setCard] = React.useState<HTMLDivElement | null>(null);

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
	return (
		// A gallery's cards draw their pages' start through the page's renderer, wherever a database shows
		<CardContentContext value={PAGE_RENDER.markdown}>
			<div className="bg-base-300 flex h-full flex-col">
				{/* Home is a place of the whole window, so its band takes the tab strip's place, with the way back */}
				{isHomeShown ? (
					<HomeBand back={<HomeBack name={workspaceName} onBack={() => shell.hideHome()} />} />
				) : (
					<TabStrip shell={shell} />
				)}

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
				<CommandPalette shell={shell} />
				<ConnectAgentDialog shell={shell} />
				<ImportDialog shell={shell} onImportNew={onImportNew} />
				<MoveDialog />
			</div>
		</CardContentContext>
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
