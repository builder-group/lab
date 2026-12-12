import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { ActionRow, FileInputIcon, FilePlusIcon, Row, SearchIcon } from '@/components';
import { opensPage, pageAncestors, PageIcon, useIsReadOnly, useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';

/**
 * An empty tab, like Notion's new tab: the ways to start, then the pages visited last, each opening in this tab, in a
 * column centered both ways in the tab, as an empty pane's message is. The ways to start are Home's rows in Home's
 * order, new, open, import, so the first screens speak one vocabulary; the tour, which leaves the workspace, stays on
 * Home and the sidebar's Finish setting up. It creates nothing until the person picks New page.
 */
export const NewTab: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const recent = useFeatureState(workspace.$recent);
	const files = useFeatureState(workspace.tree.$files);
	// The breadcrumbs under each page follow the tree
	useFeatureState(workspace.tree.$tree);
	const pages = React.useMemo(() => {
		const exists = new Set(files.map((f) => f.path));
		return recent.filter((path) => exists.has(path)).slice(0, RECENT_COUNT);
	}, [recent, files]);

	return (
		// Over the tab's whole room, so the column centers in it and scrolls on its own in a short window
		<div className="absolute inset-0 flex overflow-y-auto">
			{/* Centered in the whole pane, its empty header included, as an empty state is: the header's height again
			below the column lifts it by half the header */}
			<div className="m-auto flex w-full max-w-(--w-welcome) flex-col px-8 pt-16 pb-[calc(--spacing(16)+var(--h-pane-header))]">
				<div
					role="group"
					aria-label="Quick actions"
					// The rows' plates line up with the list below, as Home's with its mark
					className="-mx-2.5 flex flex-col gap-0.5"
				>
					{isReadOnly ? null : (
						<ActionRow
							icon={FilePlusIcon}
							title="New page"
							detail="Start a page in this tab"
							shortcut="⌘N"
							onClick={() => void workspace.maker.createPage('')}
						/>
					)}
					<ActionRow
						icon={SearchIcon}
						title="Search"
						detail="Find a page by its title or text"
						shortcut="⌘K"
						onClick={() => shell.window.$isPaletteOpen.set(true)}
					/>
					{isReadOnly ? null : (
						<ActionRow
							icon={FileInputIcon}
							title="Import from Notion…"
							detail="Bring over pages and databases"
							onClick={() => shell.$isImportOpen.set(true)}
						/>
					)}
				</div>
				<section aria-label="Recently visited" className="mt-10">
					<h2 className="text-subtle flex h-(--section-label-h) items-center text-xs font-semibold">
						Recently visited
					</h2>
					{!pages.length ? (
						<p className="text-subtle py-2 text-sm">Pages you open show here.</p>
					) : (
						<div className="-mx-2.5 mt-1 flex flex-col gap-px">
							{pages.map((path) => {
								const ancestors = pageAncestors(path, workspace.tree);
								return (
									<Row
										key={path}
										render={
											<button
												type="button"
												{...opensPage(
													(target) => workspace.tabs.open(path, target),
													() => workspace.readAhead(path)
												)}
											/>
										}
										// The library's row at the pane's, as wide as the list, its icon centered under the plates above and
										// its title on their titles' edge
										className="list-row-hover focus-visible:outline-ring-inset gap-3 rounded-(--radius-card) px-2.5"
									>
										<span className="flex w-8 shrink-0 justify-center">
											<PageIcon path={path} size="row" />
										</span>
										<span className="text-base-content shrink-0 truncate text-sm font-medium">
											{workspace.tree.pageTitle(path)}
										</span>
										{ancestors.length > 0 ? (
											<span className="text-subtle min-w-0 truncate text-xs">
												{ancestors.map((a) => a.title).join(' / ')}
											</span>
										) : null}
									</Row>
								);
							})}
						</div>
					)}
				</section>
			</div>
		</div>
	);
};

const RECENT_COUNT = 8;
