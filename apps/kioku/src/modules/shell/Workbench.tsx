import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { Card, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { RowPeekContext } from '../database';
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
import { RowPeek, useRowPeek } from './RowPeek';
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
	const { isImportPending, onImportShown, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace), [workspace]);
	const openPath = useFeatureState(workspace.$openPath);
	const review = useFeatureState(workspace.$openReview);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const peek = useRowPeek();
	const isDesignOpen = useFeatureState(shell.$isDesignOpen);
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
					<RowPeekContext value={peek.peek}>
						<Card variant="panel" className="@container min-w-0 flex-1 flex-row">
							<div className="flex min-w-0 flex-1 flex-col">
								{review != null && isReview ? (
									// A review draws its own header, with its actions on the right
									<ReviewCrumbContext value={renderReviewCrumb}>
										<PageRenderContext value={PAGE_RENDER}>
											<ReviewView key={reviewPlace(review)} target={review} />
										</PageRenderContext>
									</ReviewCrumbContext>
								) : (
									<>
										<WindowHeader
											className="pr-1.5 pl-4"
											trailing={
												shownPath != null && !isFolder ? (
													<PageActions path={shownPath} shell={shell} />
												) : null
											}
										>
											{shownPath != null ? <Breadcrumb path={shownPath} /> : null}
										</WindowHeader>
										{/* A size container, so a database's table can run to the panel's right padding */}
										<div className="@container relative min-h-0 flex-1 overflow-y-auto">
											{isDesignOpen && DesignGallery != null ? (
												<React.Suspense>
													<DesignGallery />
												</React.Suspense>
											) : isDatabase && openPath != null ? (
												<DatabasePage key={openPath} folder={openPath} />
											) : isFolder && openPath != null ? (
												<FolderView key={openPath} folder={openPath} />
											) : isPage && openPath != null ? (
												<PageView key={openPath} path={openPath} />
											) : (
												<NewTab shell={shell} />
											)}
										</div>
									</>
								)}
							</div>
							{isReview ? null : <RowPeek state={peek} />}
						</Card>
					</RowPeekContext>
				</main>
			</div>
			<CommandPalette shell={shell} />
			<ConnectAgentDialog shell={shell} />
			<ImportDialog shell={shell} />
			<BackupDialog shell={shell} />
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

// Loaded on demand and left out of release builds
const DesignGallery = import.meta.env.DEV
	? React.lazy(() => import('../design').then((m) => ({ default: m.DesignGallery })))
	: null;
