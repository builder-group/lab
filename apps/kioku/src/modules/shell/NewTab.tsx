import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, FilePlusIcon, Kbd, SearchIcon, type TIcon } from '@/components';
import { openTargetOf, pageAncestors, PageIcon, useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';

/**
 * An empty tab, like Notion's new tab: quick actions and the pages opened last, each opening in this tab, in a column
 * centered both ways in the tab, as an empty pane's message is. It creates nothing until the person picks New page.
 */
export const NewTab: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const recent = useFeatureState(workspace.$recent);
	const files = useFeatureState(workspace.tree.$files);
	// The breadcrumbs under each page follow the tree
	useFeatureState(workspace.tree.$tree);
	const pages = React.useMemo(() => {
		const exists = new Set(files.map((f) => f.path));
		return recent.filter((path) => exists.has(path)).slice(0, RECENT_COUNT);
	}, [recent, files]);

	const actions: TAction[] = [
		{
			icon: FilePlusIcon,
			label: 'New page',
			shortcut: '⌘N',
			run: () => void workspace.maker.createPage('')
		},
		{ icon: SearchIcon, label: 'Search', shortcut: '⌘K', run: () => shell.$isPaletteOpen.set(true) }
	];

	return (
		// Over the tab's whole room, so the column centers in it and scrolls on its own in a short window
		<div className="absolute inset-0 flex overflow-y-auto">
			<div className="m-auto flex w-full max-w-(--w-welcome) flex-col px-6 py-12">
				<div
					role="group"
					aria-label="Quick actions"
					className="flex flex-wrap justify-center gap-2"
				>
					{actions.map((action) => (
						<Button key={action.label} variant="solid" onClick={action.run}>
							<action.icon />
							{action.label}
							<Kbd className="text-subtle ml-1">{action.shortcut}</Kbd>
						</Button>
					))}
				</div>
				<section aria-label="Recent pages" className="mt-10">
					<h2 className="text-subtle flex h-(--h-row) items-center px-2 text-xs font-semibold">
						Recent
					</h2>
					{!pages.length ? (
						<p className="text-subtle px-2 py-2 text-sm">Pages you open show here.</p>
					) : (
						<div className="flex flex-col gap-px">
							{pages.map((path) => {
								const ancestors = pageAncestors(path, workspace.tree);
								return (
									<Button
										key={path}
										variant="bare"
										size="auto"
										onClick={(e) => workspace.tabs.open(path, openTargetOf(e))}
										// As wide as the list
										className="text-base-content hover:bg-fill-hover focus-visible:outline-ring-inset flex h-9 w-auto min-w-0 justify-start gap-2.5 rounded-(--radius-card) px-2 text-left"
									>
										<PageIcon
											path={path}
											kind={workspace.tree.entry(path)?.kind === 'page' ? 'page' : 'database'}
											size="row"
										/>
										<span className="text-base-content shrink-0 truncate text-sm font-medium">
											{workspace.tree.pageTitle(path)}
										</span>
										{ancestors.length > 0 ? (
											<span className="text-subtle min-w-0 truncate text-xs">
												{ancestors.map((a) => a.title).join(' / ')}
											</span>
										) : null}
									</Button>
								);
							})}
						</div>
					)}
				</section>
			</div>
		</div>
	);
};

interface TAction {
	icon: TIcon;
	label: string;
	shortcut: string;
	run: () => void;
}

const RECENT_COUNT = 8;
