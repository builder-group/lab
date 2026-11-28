import { useCompute } from 'feature-react/state';
import { Folder } from 'lucide-react';
import React from 'react';
import { EmptyState, PAGE_TITLE, PageFrame } from '@/components';
import { findNode, openTargetOf, PageIcon, pageTitle, useWorkspace } from '../workspace';

/** A plain folder, which has no page of its own: its title and a list of the pages, databases and folders in it */
export const FolderView: React.FC<{ folder: string }> = (props) => {
	const { folder } = props;
	const workspace = useWorkspace();
	const children = useCompute(workspace.$tree, (tree) => findNode(tree, folder)?.children ?? [], [
		folder
	]);
	return (
		<PageFrame className="pt-10">
			<div className="flex items-center gap-2">
				<span className="text-icon-muted flex size-10 items-center justify-center">
					<Folder className="size-(--icon-title)" strokeWidth={1.5} />
				</span>
				<h1 className={PAGE_TITLE}>{pageTitle(folder)}</h1>
			</div>
			{!children.length ? (
				<EmptyState title="No pages in this folder" />
			) : (
				<ul aria-label="Pages in this folder" className="mt-6 flex flex-col gap-px">
					{children.map((child) => (
						<li key={child.path}>
							<button
								type="button"
								onClick={(e) => workspace.open(child.path, openTargetOf(e))}
								className="hover:bg-section focus-visible:outline-ring-inset flex h-8 w-full min-w-0 items-center gap-2.5 rounded px-2 text-left transition-colors duration-100 outline-none"
							>
								<PageIcon path={child.path} companion={child.companion} kind={child.kind} />
								<span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
									{child.title}
								</span>
								{child.children.length > 0 ? (
									<span className="text-muted-foreground-2 shrink-0 text-xs tabular-nums">
										{child.children.length} {child.children.length === 1 ? 'page' : 'pages'}
									</span>
								) : null}
							</button>
						</li>
					))}
				</ul>
			)}
		</PageFrame>
	);
};
