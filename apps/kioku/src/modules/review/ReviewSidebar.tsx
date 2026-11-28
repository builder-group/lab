import { useFeatureState } from 'feature-react/state';
import { ArrowLeft, Ellipsis } from 'lucide-react';
import React from 'react';
import {
	IconButton,
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuTrigger,
	SidebarRow
} from '@/components';
import { PageIcon, pageTitle, useWorkspace } from '../workspace';
import { ChangesView } from './ChangesView';

/**
 * The sidebar's changes and history, like VS Code's source control and its graph, with a row back to the pages.
 * `history` scopes it to the current tab's page, like VS Code's Timeline: a review of the page's change or version
 * counts as the page.
 */
export const ReviewSidebar: React.FC<TReviewSidebarProps> = (props) => {
	const { view, onBack } = props;
	const workspace = useWorkspace();
	const openPath = useFeatureState(workspace.$openPath);
	const openReview = useFeatureState(workspace.$openReview);
	const pagePath = openPath ?? openReview?.path ?? null;
	const isHistory = view === 'history';
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 items-center gap-0.5 px-2 pb-1">
				<SidebarRow onClick={onBack} aria-label="Back to pages" className="min-w-0 flex-1">
					<ArrowLeft />
					<span className="text-foreground flex-1 truncate">
						{isHistory ? 'History' : 'Changes'}
					</span>
				</SidebarRow>
				<ChangesMenu />
			</div>
			{isHistory && pagePath != null ? (
				<p className="text-muted-foreground-1 flex h-6 shrink-0 items-center gap-1.5 px-4 text-xs">
					<PageIcon path={pagePath} className="size-3.5 text-[12px]" />
					<span className="truncate">{pageTitle(pagePath)}</span>
				</p>
			) : null}
			{isHistory && pagePath == null ? (
				<p className="text-muted-foreground-2 px-4 py-1 text-xs">Open a page to see its history</p>
			) : (
				<ChangesView key={isHistory ? pagePath : null} path={isHistory ? pagePath : null} />
			)}
		</div>
	);
};

interface TReviewSidebarProps {
	view: 'changes' | 'history';
	onBack: () => void;
}

/** Settings of Changes, which are rarely changed and so stay out of the list */
const ChangesMenu: React.FC = () => {
	const { versions } = useWorkspace();
	const autoSave = useFeatureState(versions.$autoSave);
	return (
		<Menu>
			<MenuTrigger render={<IconButton label="More actions" />}>
				<Ellipsis />
			</MenuTrigger>
			<MenuContent align="end">
				<MenuCheckboxItem
					checked={autoSave}
					onCheckedChange={(checked) => versions.setAutoSave(checked)}
				>
					Save a version after 2 min idle
				</MenuCheckboxItem>
			</MenuContent>
		</Menu>
	);
};
