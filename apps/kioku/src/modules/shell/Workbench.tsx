import { useCompute, useFeatureState } from 'feature-react/state';
import { GitCompareArrows } from 'lucide-react';
import React from 'react';
import { Button, Card, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { DatabaseView } from '../database';
import { PageView } from '../page';
import { ReviewView } from '../review';
import { findNode, reviewPlace, reviewTitle, useWorkspace } from '../workspace';
import { CommandPalette } from './CommandPalette';
import { ConnectAgentDialog } from './ConnectAgentDialog';
import { MoveDialog } from './MoveDialog';
import { ShellCx } from './ShellCx';
import { Sidebar } from './Sidebar';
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
	const shownPath = !isDesignOpen && review == null && (isPage || isDatabase) ? openPath : null;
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
								trailing={shownPath != null ? <PageActions path={shownPath} shell={shell} /> : null}
							>
								{review != null && !isDesignOpen ? (
									<span className="text-foreground flex min-w-0 items-center gap-1.5 px-2 text-sm font-medium">
										<GitCompareArrows className="text-icon-muted size-(--icon-sm) shrink-0" />
										<span className="truncate">{reviewTitle(review)}</span>
									</span>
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
									<ReviewView key={reviewPlace(review)} target={review} />
								) : isDatabase && openPath != null ? (
									<DatabaseView key={openPath} folder={openPath} />
								) : isPage && openPath != null ? (
									<PageView key={openPath} path={openPath} />
								) : (
									<EmptyState />
								)}
							</div>
						</div>
					</Card>
				</main>
			</div>
			<CommandPalette shell={shell} />
			<ConnectAgentDialog shell={shell} />
			<MoveDialog shell={shell} />
		</div>
	);
};

interface TWorkbenchProps {
	onSwitch: () => void;
	onClose: () => void;
}

// Loaded on demand and left out of release builds
const DesignGallery = import.meta.env.DEV
	? React.lazy(() => import('../design').then((m) => ({ default: m.DesignGallery })))
	: null;

const EmptyState: React.FC = () => {
	const workspace = useWorkspace();
	return (
		<div className="flex h-full items-center justify-center pb-16">
			<Button variant="solid" onClick={() => void workspace.openToday()}>
				Open today's page
			</Button>
		</div>
	);
};
