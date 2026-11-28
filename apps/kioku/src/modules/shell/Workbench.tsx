import { useCompute, useFeatureState } from 'feature-react/state';
import { History, PanelLeft, X } from 'lucide-react';
import React from 'react';
import { Button, IconButton, TrafficLightInset, WindowHeader } from '@/components';
import { hasTrafficLights } from '@/environment';
import { cn } from '@/lib';
import { DatabaseView } from '../database';
import { PageView } from '../page';
import { ChangesPanel, HistoryPanel } from '../versions';
import { EmojiIcon, findNode, pageTitle, usePageIcon, useWorkspace } from '../workspace';
import { CommandPalette } from './CommandPalette';
import { ConnectAgentDialog } from './ConnectAgentDialog';
import { ShellCx } from './ShellCx';
import { Sidebar } from './Sidebar';

/** The open workspace: sidebar, the open page or database as an inset panel, and the changes or history panel */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const shell = React.useMemo(() => new ShellCx(workspace), [workspace]);
	const openPath = useFeatureState(workspace.$openPath);
	const panel = useFeatureState(workspace.$panel);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const openKind = useCompute(
		workspace.$tree,
		(tree) => (openPath == null ? null : (findNode(tree, openPath)?.kind ?? null)),
		[openPath]
	);

	React.useEffect(() => shell.mount(), [shell]);

	const isDatabase = openKind === 'database';
	const isPage = openPath?.endsWith('.md') === true;
	return (
		<div className="flex h-full">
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
			<main className={cn('flex min-w-0 flex-1 gap-2 py-2 pr-2', !isSidebarOpen && 'pl-2')}>
				<div className="bg-panel shadow-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
					<WindowHeader
						className="pr-2 pl-4"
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
							isPage ? (
								<Button
									variant="ghost"
									className={cn(panel === 'history' && 'bg-secondary text-foreground')}
									onClick={() => workspace.togglePanel('history')}
								>
									<History />
									History
								</Button>
							) : null
						}
					>
						<Breadcrumb path={openPath} />
					</WindowHeader>
					<div className="min-h-0 flex-1 overflow-y-auto">
						{isDatabase && openPath != null ? (
							<DatabaseView key={openPath} folder={openPath} />
						) : null}
						{isPage && openPath != null ? <PageView key={openPath} path={openPath} /> : null}
						{!isDatabase && !isPage ? <EmptyState /> : null}
					</div>
				</div>
				{panel != null ? (
					<aside className="bg-panel shadow-card flex w-[360px] shrink-0 flex-col overflow-hidden rounded-xl">
						<WindowHeader
							className="pr-2 pl-4"
							leading={
								<h2 className="text-foreground text-sm font-medium">
									{panel === 'changes' ? 'Changes' : 'History'}
								</h2>
							}
							trailing={
								<IconButton label="Close" size="xs" onClick={() => workspace.$panel.set(null)}>
									<X />
								</IconButton>
							}
						/>
						<div className="min-h-0 flex-1">
							{panel === 'changes' ? <ChangesPanel /> : <HistoryPanel />}
						</div>
					</aside>
				) : null}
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

const Breadcrumb: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	if (path == null) {
		return null;
	}
	const parts = path.split('/');
	return (
		<nav className="text-muted-foreground-1 flex min-w-0 items-center gap-0.5 text-sm">
			{parts.map((part, i) => {
				const partPath = parts.slice(0, i + 1).join('/');
				const isLast = i === parts.length - 1;
				const isFolder = !isLast;
				return (
					<React.Fragment key={partPath}>
						{i > 0 ? <span className="text-muted-foreground-3 px-0.5">/</span> : null}
						<button
							type="button"
							disabled={
								isLast ||
								(isFolder && findNode(workspace.$tree.get(), partPath)?.kind !== 'database')
							}
							onClick={() => workspace.open(partPath)}
							className={cn(
								'enabled:hover:bg-secondary enabled:hover:text-foreground flex h-6 min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors',
								isLast && 'text-foreground'
							)}
						>
							<CrumbIcon path={partPath} />
							<span className="truncate">{pageTitle(part)}</span>
						</button>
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
