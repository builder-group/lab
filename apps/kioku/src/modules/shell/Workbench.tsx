import { useCompute, useFeatureState } from 'feature-react/state';
import { ChevronRight, GitCompareArrows } from 'lucide-react';
import React from 'react';
import { Button, Card, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { DatabaseView } from '../database';
import { PageView } from '../page';
import { ReviewView } from '../review';
import {
	EmojiIcon,
	findNode,
	pageTitle,
	reviewPlace,
	reviewTitle,
	usePageIcon,
	useWorkspace
} from '../workspace';
import { CommandPalette } from './CommandPalette';
import { ConnectAgentDialog } from './ConnectAgentDialog';
import { ShellCx } from './ShellCx';
import { Sidebar } from './Sidebar';
import { TabStrip } from './TabStrip';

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
	return (
		<div className="bg-chrome flex h-full flex-col">
			<TabStrip shell={shell} />
			<div className="flex min-h-0 flex-1">
				<Sidebar shell={shell} onSwitch={onSwitch} onClose={onClose} />
				<main className={cn('isolate flex min-w-0 flex-1 pr-2 pb-2', !isSidebarOpen && 'pl-2')}>
					<Card variant="panel" className="@container min-w-0 flex-1 flex-row">
						<div className="flex min-w-0 flex-1 flex-col">
							<WindowHeader className="pr-1.5 pl-4">
								{review != null && !isDesignOpen ? (
									<span className="text-foreground flex min-w-0 items-center gap-1.5 px-2 text-sm font-medium">
										<GitCompareArrows className="text-icon-muted size-(--icon-sm) shrink-0" />
										<span className="truncate">{reviewTitle(review)}</span>
									</span>
								) : (
									<Breadcrumb path={isDesignOpen ? null : openPath} />
								)}
							</WindowHeader>
							<div className="relative min-h-0 flex-1 overflow-y-auto">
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

const Breadcrumb: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	if (path == null) {
		return null;
	}
	const parts = path.split('/');
	return (
		<nav className="flex min-w-0 items-center gap-0.5">
			{parts.map((part, i) => {
				const partPath = parts.slice(0, i + 1).join('/');
				const isLast = i === parts.length - 1;
				const isFolder = !isLast;
				return (
					<React.Fragment key={partPath}>
						{i > 0 ? (
							<ChevronRight className="text-muted-foreground-3 size-(--icon-xs) shrink-0" />
						) : null}
						<Button
							variant="ghost"
							size="xs"
							disabled={
								isLast ||
								(isFolder && findNode(workspace.$tree.get(), partPath)?.kind !== 'database')
							}
							onClick={() => workspace.open(partPath)}
							className={cn(
								'min-w-0 text-sm disabled:opacity-100 data-disabled:opacity-100',
								isLast && '[--intent-text:var(--fg)]'
							)}
						>
							<CrumbIcon path={partPath} />
							<span className="truncate">{pageTitle(part)}</span>
						</Button>
					</React.Fragment>
				);
			})}
		</nav>
	);
};

/** A crumb's emoji: the page's, the database's, or for a folder of subpages its page's */
const CrumbIcon: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const own = usePageIcon(path);
	const page = usePageIcon(`${path}.md`);
	const icon = own ?? page;
	return icon != null ? <EmojiIcon icon={icon} className="text-[14px]" /> : null;
};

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
