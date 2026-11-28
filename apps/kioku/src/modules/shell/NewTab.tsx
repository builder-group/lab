import { useCompute, useFeatureState } from 'feature-react/state';
import { FilePlus, Search, Sun, type LucideIcon } from 'lucide-react';
import React from 'react';
import { Button, Kbd, PageFrame } from '@/components';
import {
	DATABASE_FILE,
	openTargetOf,
	pageAncestors,
	PageIcon,
	pageTitle,
	parentPath,
	useWorkspace
} from '../workspace';
import type { ShellCx } from './ShellCx';

/**
 * An empty tab, like Notion's new tab: quick actions and the pages opened last, each opening in this tab. It
 * creates nothing until the person picks New page or today's page.
 */
export const NewTab: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const recent = useFeatureState(workspace.$recent);
	const files = useFeatureState(workspace.$files);
	const tree = useFeatureState(workspace.$tree);
	const hasDaily = useCompute(workspace.repeats.$repeats, (list) =>
		list.some((r) => r.repeat.every === 'day')
	);
	const pages = React.useMemo(() => {
		const exists = new Set(
			files.map((f) => (f.path.endsWith(`/${DATABASE_FILE}`) ? parentPath(f.path) : f.path))
		);
		return recent.filter((path) => exists.has(path)).slice(0, RECENT_COUNT);
	}, [recent, files]);

	const actions: TAction[] = [
		{
			icon: FilePlus,
			label: 'New page',
			shortcut: '⌘N',
			run: () => void workspace.createPage('')
		},
		...(hasDaily
			? [
					{
						icon: Sun,
						label: 'Today’s page',
						shortcut: '⌘J',
						run: () => void workspace.openToday()
					}
				]
			: []),
		{ icon: Search, label: 'Search', shortcut: '⌘K', run: () => shell.$isPaletteOpen.set(true) }
	];

	return (
		<PageFrame className="pt-20">
			<div role="group" aria-label="Quick actions" className="flex flex-wrap gap-2">
				{actions.map((action) => (
					<Button key={action.label} variant="solid" size="base" onClick={action.run}>
						<action.icon />
						{action.label}
						<Kbd className="text-muted-foreground-2 ml-1">{action.shortcut}</Kbd>
					</Button>
				))}
			</div>
			<section aria-label="Recent pages" className="mt-10">
				<h2 className="text-muted-foreground-2 flex h-7 items-center px-2 text-xs font-medium">
					Recent
				</h2>
				{!pages.length ? (
					<p className="text-muted-foreground-2 px-2 py-2 text-sm">Pages you open show here.</p>
				) : (
					<div className="flex flex-col gap-px">
						{pages.map((path) => {
							const ancestors = pageAncestors(path, tree, (p) => workspace.exists(p));
							return (
								<button
									key={path}
									type="button"
									onClick={(e) => workspace.open(path, openTargetOf(e))}
									className="hover:bg-section focus-visible:outline-ring-inset flex h-9 min-w-0 items-center gap-2.5 rounded-(--radius-card) px-2 text-left outline-none"
								>
									<PageIcon
										path={path}
										kind={path.endsWith('.md') ? 'page' : 'database'}
										size="row"
									/>
									<span className="text-foreground shrink-0 truncate text-sm font-medium">
										{pageTitle(path)}
									</span>
									{ancestors.length > 0 ? (
										<span className="text-muted-foreground-2 min-w-0 truncate text-xs">
											{ancestors.map((a) => a.title).join(' / ')}
										</span>
									) : null}
								</button>
							);
						})}
					</div>
				)}
			</section>
		</PageFrame>
	);
};

interface TAction {
	icon: LucideIcon;
	label: string;
	shortcut: string;
	run: () => void;
}

const RECENT_COUNT = 8;
