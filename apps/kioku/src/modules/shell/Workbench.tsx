import { useCompute, useFeatureState } from 'feature-react/state';
import { ChevronRight, History, PanelLeft, X } from 'lucide-react';
import React from 'react';
import {
	Button,
	Card,
	IconButton,
	ResizeRail,
	TrafficLightInset,
	WindowHeader
} from '@/components';
import { hasTrafficLights } from '@/environment';
import { cn } from '@/lib';
import { DatabaseView } from '../database';
import { PageView } from '../page';
import { ChangesPanel, HistoryPanel } from '../versions';
import {
	EmojiIcon,
	findNode,
	pageTitle,
	usePageIcon,
	useWorkspace,
	type TSidePanel
} from '../workspace';
import { CommandPalette } from './CommandPalette';
import { ConnectAgentDialog } from './ConnectAgentDialog';
import { PANEL_WIDTH, ShellCx } from './ShellCx';
import { Sidebar } from './Sidebar';

/**
 * The open workspace, framed like Capy: the sidebar on the window background, and the open page or database in an
 * inset panel with the changes or history panel inside it, behind a hairline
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
	return (
		<div className="bg-chrome flex h-full">
			<Sidebar shell={shell} onSwitch={onSwitch} onClose={onClose} />
			{/* Stays put in the traffic light band whether the sidebar is open or not */}
			<div className={cn('fixed top-3 z-20', hasTrafficLights ? 'left-[76px]' : 'left-3')}>
				<IconButton
					label={isSidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
					shortcut="⌘\"
					onClick={() => shell.toggleSidebar()}
				>
					<PanelLeft />
				</IconButton>
			</div>
			<main className={cn('isolate flex min-w-0 flex-1 py-2 pr-2', !isSidebarOpen && 'pl-2')}>
				<Card variant="panel" className="@container min-w-0 flex-1 flex-row">
					<div className="flex min-w-0 flex-1 flex-col">
						<WindowHeader
							className="pr-1.5 pl-4"
							leading={
								isSidebarOpen ? null : (
									// Clears the traffic lights and the sidebar button, which sit over this bar
									<>
										<TrafficLightInset className="-ml-2" />
										<div data-tauri-drag-region className="h-full w-9 shrink-0" />
									</>
								)
							}
							trailing={
								isPage && !isDesignOpen ? (
									<Button
										variant="ghost"
										data-selected={panel === 'history' ? '' : undefined}
										onClick={() => workspace.togglePanel('history')}
									>
										<History />
										History
									</Button>
								) : null
							}
						>
							<Breadcrumb path={isDesignOpen ? null : openPath} />
						</WindowHeader>
						<div className="relative min-h-0 flex-1 overflow-y-auto">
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
