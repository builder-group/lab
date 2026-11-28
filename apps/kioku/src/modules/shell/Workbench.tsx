import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { Card, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { DatabaseView } from '../database';
import { PagePart, PageView } from '../page';
import { PageMarkdownContext, ReviewCrumb, ReviewView } from '../review';
import { findNode, reviewPlace, useWorkspace } from '../workspace';
import { CommandPalette } from './CommandPalette';
import { ConnectAgentDialog } from './ConnectAgentDialog';
import { FolderView } from './FolderView';
import { JournalSetupDialog } from './JournalSetupDialog';
import { MoveDialog } from './MoveDialog';
import { NewTab } from './NewTab';
import { ShellCx } from './ShellCx';
import { Sidebar } from './Sidebar';
import { BackupDialog } from './SyncDialog';
import { TabStrip } from './TabStrip';
import { Breadcrumb, PageActions } from './TopBar';

/**
 * The open workspace, framed like Capy: the tab strip and the sidebar on the window background, and the current
 * tab's page, database or review in an inset panel
 */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace), [workspace]);
	const openPath = useFeatureState(workspace.$openPath);
	const review = useFeatureState(workspace.$openReview);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const isDesignOpen = useFeatureState(shell.$isDesignOpen);
	const openKind = useCompute(
		workspace.$tree,
		(tree) => (openPath == null ? null : (findNode(tree, openPath)?.kind ?? null)),
		[openPath]
	);

	React.useEffect(() => shell.mount(), [shell]);
	// Opening a page leaves the gallery
	React.useEffect(
		() => workspace.$openPath.listen(() => shell.$isDesignOpen.set(false)),
		[workspace, shell]
	);

	const isDatabase = openKind === 'database';
	const isPage = openPath?.endsWith('.md') === true;
	const isFolder = openKind === 'folder';
	const shownPath =
		!isDesignOpen && review == null && (isPage || isDatabase || isFolder) ? openPath : null;
	return (
		<div className="bg-chrome flex h-full flex-col">
			<TabStrip shell={shell} />
			<div className="flex min-h-0 flex-1">
				<Sidebar shell={shell} onSwitch={onSwitch} onClose={onClose} />
				<main className={cn('isolate flex min-w-0 flex-1 pr-2 pb-2', !isSidebarOpen && 'pl-2')}>
					<Card variant="panel" className="@container min-w-0 flex-1 flex-row">
						<div className="flex min-w-0 flex-1 flex-col">
							<WindowHeader
								className="pr-1.5 pl-4"
								trailing={
									shownPath != null && !isFolder ? (
										<PageActions path={shownPath} shell={shell} />
									) : null
								}
							>
								{review != null && !isDesignOpen ? (
									<ReviewCrumb target={review} />
								) : shownPath != null ? (
									<Breadcrumb path={shownPath} />
								) : null}
							</WindowHeader>
							{/* A size container, so a database's table can run to the panel's right padding */}
							<div className="@container relative min-h-0 flex-1 overflow-y-auto">
								{isDesignOpen && DesignGallery != null ? (
									<React.Suspense>
										<DesignGallery />
									</React.Suspense>
								) : review != null ? (
									<PageMarkdownContext value={renderPageMarkdown}>
										<ReviewView key={reviewPlace(review)} target={review} />
									</PageMarkdownContext>
								) : isDatabase && openPath != null ? (
									<DatabaseView key={openPath} folder={openPath} />
								) : isFolder && openPath != null ? (
									<FolderView key={openPath} folder={openPath} />
								) : isPage && openPath != null ? (
									<PageView key={openPath} path={openPath} />
								) : (
									<NewTab shell={shell} />
								)}
							</div>
						</div>
					</Card>
				</main>
			</div>
			<CommandPalette shell={shell} />
			<ConnectAgentDialog shell={shell} />
			<BackupDialog shell={shell} />
			<MoveDialog shell={shell} />
			<JournalSetupDialog />
		</div>
	);
};

interface TWorkbenchProps {
	onSwitch: () => void;
	onClose: () => void;
}

/** A review shows a page's blocks as the page does, through the page's own renderer, changes marked against `before` */
function renderPageMarkdown(path: string, markdown: string, before?: string): React.ReactNode {
	return (
		<PagePart key={`${before}\u0000${markdown}`} path={path} markdown={markdown} before={before} />
	);
}

// Loaded on demand and left out of release builds
const DesignGallery = import.meta.env.DEV
	? React.lazy(() => import('../design').then((m) => ({ default: m.DesignGallery })))
	: null;
