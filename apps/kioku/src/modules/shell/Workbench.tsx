import { useCompute, useFeatureState } from 'feature-react/state';
import { ChevronRight, History, X } from 'lucide-react';
import React from 'react';
import { Button } from '@/components';
import { cn } from '@/lib';
import { DatabaseView } from '../database';
import { PageView } from '../page';
import { ChangesPanel, HistoryPanel } from '../versions';
import { findNode, pageTitle, useWorkspace } from '../workspace';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';

/** The open workspace: sidebar, the open page or database, and the changes or history panel */
export const Workbench: React.FC<TWorkbenchProps> = (props) => {
	const { onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const openPath = useFeatureState(workspace.$openPath);
	const panel = useFeatureState(workspace.$panel);
	const openKind = useCompute(
		workspace.$tree,
		(tree) => (openPath == null ? null : (findNode(tree, openPath)?.kind ?? null)),
		[openPath]
	);
	const [isPaletteOpen, setIsPaletteOpen] = React.useState(false);

	React.useEffect(() => {
		const onKey = (e: KeyboardEvent): void => {
			if (!e.metaKey) {
				return;
			}
			const actions: Record<string, () => void> = {
				k: () => setIsPaletteOpen((v) => !v),
				j: () => void workspace.openToday(),
				s: () => void workspace.versions.save(),
				n: () => void workspace.createPage('')
			};
			const action = actions[e.key.toLowerCase()];
			if (action != null && !e.shiftKey && !e.altKey) {
				e.preventDefault();
				action();
			}
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [workspace]);

	const isDatabase = openKind === 'database';
	const isPage = openPath?.endsWith('.md') === true;
	return (
		<div className="flex h-full">
			<Sidebar onSearch={() => setIsPaletteOpen(true)} onSwitch={onSwitch} onClose={onClose} />
			<main className="flex min-w-0 flex-1 gap-2 py-2 pr-2">
				<div className="bg-panel shadow-panel flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
					<div data-tauri-drag-region className="flex h-11 shrink-0 items-center gap-1 px-3">
						<Breadcrumb path={openPath} />
						<div className="flex-1" data-tauri-drag-region />
						{isPage ? (
							<Button
								size="sm"
								className={cn(panel === 'history' && 'bg-hover text-fg')}
								onClick={() => workspace.togglePanel('history')}
							>
								<History />
								History
							</Button>
						) : null}
					</div>
					<div className="min-h-0 flex-1 overflow-y-auto">
						{isDatabase && openPath != null ? (
							<DatabaseView key={openPath} folder={openPath} />
						) : null}
						{isPage && openPath != null ? <PageView key={openPath} path={openPath} /> : null}
						{!isDatabase && !isPage ? <EmptyState /> : null}
					</div>
				</div>
				{panel != null ? (
					<aside className="bg-panel shadow-panel flex w-[360px] shrink-0 flex-col overflow-hidden rounded-xl">
						<div className="flex h-11 shrink-0 items-center px-4">
							<h2 className="text-fg flex-1 text-sm font-semibold">
								{panel === 'changes' ? 'Changes' : 'History'}
							</h2>
							<Button
								size="icon-xs"
								aria-label="Close panel"
								onClick={() => workspace.$panel.set(null)}
							>
								<X />
							</Button>
						</div>
						<div className="min-h-0 flex-1">
							{panel === 'changes' ? <ChangesPanel /> : <HistoryPanel />}
						</div>
					</aside>
				) : null}
			</main>
			{isPaletteOpen ? <CommandPalette onClose={() => setIsPaletteOpen(false)} /> : null}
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
		<nav className="text-fg-2 flex min-w-0 items-center gap-0.5 text-sm">
			{parts.map((part, i) => {
				const partPath = parts.slice(0, i + 1).join('/');
				const isLast = i === parts.length - 1;
				const isFolder = !isLast;
				return (
					<React.Fragment key={partPath}>
						{i > 0 ? <ChevronRight className="text-fg-3 size-3.5 shrink-0" /> : null}
						<button
							type="button"
							disabled={
								isLast ||
								(isFolder && findNode(workspace.$tree.get(), partPath)?.kind !== 'database')
							}
							onClick={() => workspace.open(partPath)}
							className={cn(
								'enabled:hover:bg-hover truncate rounded px-1.5 py-0.5',
								isLast && 'text-fg'
							)}
						>
							{pageTitle(part)}
						</button>
					</React.Fragment>
				);
			})}
		</nav>
	);
};

const EmptyState: React.FC = () => {
	const workspace = useWorkspace();
	return (
		<div className="flex h-full flex-col items-center justify-center gap-3 pb-20 text-center">
			<p className="text-fg-2 text-sm">Nothing open</p>
			<Button variant="secondary" onClick={() => void workspace.openToday()}>
				Open today's page
			</Button>
		</div>
	);
};
