import { useCompute, useFeatureState } from 'feature-react/state';
import { History, X } from 'lucide-react';
import React from 'react';
import { Button, Card, IconButton, ResizeRail, WindowHeader } from '@/components';
import { cn } from '@/lib';
import { DatabaseView } from '../database';
import { PageView } from '../page';
import { ChangesPanel, HistoryPanel } from '../versions';
import { findNode, useWorkspace, type TSidePanel } from '../workspace';
import { CommandPalette } from './CommandPalette';
import { ConnectAgentDialog } from './ConnectAgentDialog';
import { MoveDialog } from './MoveDialog';
import { PANEL_WIDTH, ShellCx } from './ShellCx';
import { Sidebar } from './Sidebar';
import { TabStrip } from './TabStrip';
import { Breadcrumb, PageActions } from './TopBar';

/**
 * The open workspace, framed like Capy: the tab strip and the sidebar on the window background, and the current
 * tab's page or database in an inset panel with the changes or history panel inside it, behind a hairline
 */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace), [workspace]);
	const openPath = useFeatureState(workspace.$openPath);
	const panel = useFeatureState(workspace.$panel);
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
	const shownPath = !isDesignOpen && (isPage || isDatabase) ? openPath : null;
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
									shownPath != null ? (
										<PageActions path={shownPath} shell={shell}>
											{isPage ? (
												<Button
													variant="ghost"
													data-selected={panel === 'history' ? '' : undefined}
													onClick={() => workspace.togglePanel('history')}
												>
													<History />
													History
												</Button>
											) : null}
										</PageActions>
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
									<DatabaseView key={openPath} folder={openPath} />
								) : isPage && openPath != null ? (
									<PageView key={openPath} path={openPath} />
								) : (
									<EmptyState />
								)}
							</div>
						</div>
						<RightPanel shell={shell} panel={panel} />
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

/**
 * Changes or History beside the page, inside the panel: it slides open and closed, and its left edge resizes it
 * between 320px and all but 320px of the panel
 */
const RightPanel: React.FC<{ shell: ShellCx; panel: TSidePanel }> = (props) => {
	const { shell, panel } = props;
	const workspace = useWorkspace();
	const width = useFeatureState(shell.$panelWidth);
	const ref = React.useRef<HTMLElement>(null);
	const [isResizing, setIsResizing] = React.useState(false);
	// The panel last shown, kept while it slides closed
	const [shown, setShown] = React.useState(panel);
	if (panel != null && panel !== shown) {
		setShown(panel);
	}
	const [containerWidth, setContainerWidth] = React.useState<number | null>(null);
	React.useEffect(() => {
		const container = ref.current?.parentElement;
		if (container == null) {
			return;
		}
		const observer = new ResizeObserver(() => setContainerWidth(container.clientWidth));
		observer.observe(container);
		return () => observer.disconnect();
	}, []);

	const isOpen = panel != null;
	const max = Math.max(PANEL_WIDTH.min, (containerWidth ?? Infinity) - PANEL_WIDTH.min);
	const shownWidth = Math.min(width, max);

	return (
		<aside
			ref={ref}
			aria-label={shown === 'history' ? 'History' : 'Changes'}
			aria-hidden={!isOpen}
			inert={!isOpen}
			style={{ width: isOpen ? shownWidth : 0 }}
			onTransitionEnd={(e) => {
				if (e.target === e.currentTarget && !isOpen) {
					setShown(null);
				}
			}}
			className={cn(
				'relative flex shrink-0 flex-col overflow-hidden',
				isOpen && 'border-border-1 border-l-[0.5px]',
				!isResizing && 'ease-out-quint transition-[width]',
				isOpen ? 'duration-base' : 'duration-fast'
			)}
		>
			<div
				style={{ width: shownWidth }}
				className={cn(
					'ease-out-quint flex h-full shrink-0 flex-col transition-[opacity,translate]',
					isOpen
						? 'duration-base translate-x-0 opacity-100 delay-[40ms]'
						: 'translate-x-4 opacity-0 delay-0 duration-[120ms]'
				)}
			>
				<WindowHeader
					className="pr-1.5 pl-4"
					leading={
						<h2 className="text-foreground text-sm font-medium">
							{shown === 'history' ? 'History' : 'Changes'}
						</h2>
					}
					trailing={
						<IconButton label="Close" onClick={() => workspace.$panel.set(null)}>
							<X />
						</IconButton>
					}
				/>
				<div className="min-h-0 flex-1">
					{shown === 'changes' ? <ChangesPanel /> : shown === 'history' ? <HistoryPanel /> : null}
				</div>
			</div>
			{isOpen ? (
				<ResizeRail
					edge="left"
					label="Resize panel"
					width={shownWidth}
					min={PANEL_WIDTH.min}
					max={max}
					onResize={(next) => {
						setIsResizing(true);
						shell.resizePanel(next);
					}}
					onResizeEnd={() => {
						setIsResizing(false);
						shell.savePanelWidth();
					}}
				/>
			) : null}
		</aside>
	);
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
