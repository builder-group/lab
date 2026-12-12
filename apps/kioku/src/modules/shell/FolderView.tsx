import { useCompute } from 'feature-react/state';
import React from 'react';
import { Button, ContentRow, EmptyState, FolderIcon } from '@/components';
import { counted } from '@/lib';
import { PAGE_TITLE, PageFrame } from '@/ui';
import { findNode, opensPage, PageIcon, useWorkspace } from '../workspace';

/** A plain folder, which has no page of its own: its title and a list of the pages, databases and folders in it */
export const FolderView: React.FC<{ folder: string }> = (props) => {
	const { folder } = props;
	const workspace = useWorkspace();
	const children = useCompute(
		workspace.tree.$tree,
		(tree) => findNode(tree, folder)?.children ?? [],
		[folder]
	);
	return (
		<PageFrame className="pt-10">
			<div className="flex items-center gap-2">
				<span
					// size: the folder's glyph beside its title, as a page's icon sits by its title
					className="text-faint flex size-10 items-center justify-center"
				>
					<FolderIcon className="size-(--icon-title) [--icon-stroke:var(--icon-stroke-large)]" />
				</span>
				<h1 className={PAGE_TITLE}>{workspace.tree.pageTitle(folder)}</h1>
			</div>
			{!children.length ? (
				<EmptyState title="No pages in this folder" />
			) : (
				<ul aria-label="Pages in this folder" className="mt-6 flex flex-col gap-px">
					{children.map((child) => (
						<li key={child.path}>
							<ContentRow
								render={
									<Button
										variant="bare"
										size="auto"
										{...opensPage(
											(target) => workspace.tabs.open(child.path, target),
											() => workspace.readAhead(child.path)
										)}
									/>
								}
								className="text-base-content w-full justify-start gap-2.5"
							>
								<PageIcon path={child.path} />
								<span className="text-base-content label-fade flex-1 text-sm font-medium">
									{child.title}
								</span>
								{child.children.length > 0 ? (
									<span className="text-subtle shrink-0 text-xs tabular-nums">
										{counted(child.children.length, 'page', 'pages')}
									</span>
								) : null}
							</ContentRow>
						</li>
					))}
				</ul>
			)}
		</PageFrame>
	);
};
