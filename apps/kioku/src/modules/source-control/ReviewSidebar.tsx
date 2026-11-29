import { useFeatureState } from 'feature-react/state';
import { X } from 'lucide-react';
import React from 'react';
import { IconButton } from '@/components';
import { PageIcon, pageTitle, useWorkspace } from '../workspace';
import { ChangesView } from './ChangesView';

/**
 * The sidebar's Versions tab: changes and versions, like VS Code's source control and its graph. `isPageHistory`
 * scopes it to the current tab's page, like VS Code's Timeline, with the page named above and a way back to all
 * changes; a review of the page's change or version counts as the page.
 */
export const ReviewSidebar: React.FC<TReviewSidebarProps> = (props) => {
	const { isPageHistory, onShowAll } = props;
	const workspace = useWorkspace();
	const openPath = useFeatureState(workspace.$openPath);
	const openReview = useFeatureState(workspace.$openReview);
	const pagePath = isPageHistory ? (openPath ?? openReview?.path ?? null) : null;
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{pagePath != null ? (
				<div
					role="group"
					aria-label="History"
					className="flex h-7 shrink-0 items-center gap-1.5 pr-2 pl-3"
				>
					<PageIcon path={pagePath} className="size-3.5 text-[12px]" />
					<span className="text-foreground min-w-0 flex-1 truncate text-sm">
						{pageTitle(pagePath)}
					</span>
					<IconButton label="Show all changes" size="2xs" onClick={onShowAll}>
						<X />
					</IconButton>
				</div>
			) : null}
			<ChangesView key={pagePath} path={pagePath} />
		</div>
	);
};

interface TReviewSidebarProps {
	isPageHistory: boolean;
	onShowAll: () => void;
}
