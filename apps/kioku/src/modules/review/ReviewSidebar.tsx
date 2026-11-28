import { useFeatureState } from 'feature-react/state';
import { ArrowLeft, Ellipsis } from 'lucide-react';
import React from 'react';
import { IconButton, Menu, MenuContent, MenuItem, MenuTrigger, SidebarRow } from '@/components';
import { PageIcon, pageTitle, useWorkspace } from '../workspace';
import { ChangesView } from './ChangesView';
import { VersionSettingsDialog } from './VersionSettingsDialog';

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
						{isHistory ? 'History' : 'Source control'}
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

/**
 * Changes' ⋯ menu. How versions are made is rarely changed, so it stays out of the list in a dialog of its own,
 * until the app's Settings page takes it.
 */
const ChangesMenu: React.FC = () => {
	const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
	return (
		<>
			<Menu>
				<MenuTrigger render={<IconButton label="More actions" />}>
					<Ellipsis />
				</MenuTrigger>
				<MenuContent align="end" className="w-48">
					<MenuItem onClick={() => setIsSettingsOpen(true)}>Version settings…</MenuItem>
				</MenuContent>
			</Menu>
			<VersionSettingsDialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
		</>
	);
};
