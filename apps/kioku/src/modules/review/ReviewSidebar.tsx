import { ArrowLeft } from 'lucide-react';
import React from 'react';
import { SidebarRow } from '@/components';
import { ChangesView } from './ChangesView';
import { VersionsSection } from './HistoryView';

/**
 * The sidebar's changes, opened from its footer: a row back to the pages, what waits for review or a version, and
 * earlier versions folded below, like VS Code's source control with its graph. No tabs: one list, one place.
 */
export const ReviewSidebar: React.FC<TReviewSidebarProps> = (props) => {
	const { showVersions, onBack } = props;
	const [isVersionsOpen, setIsVersionsOpen] = React.useState(showVersions);
	// Asking for the versions, such as from a page's "Edited …", unfolds them
	const [askedFor, setAskedFor] = React.useState(showVersions);
	if (showVersions !== askedFor) {
		setAskedFor(showVersions);
		if (showVersions) {
			setIsVersionsOpen(true);
		}
	}
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="shrink-0 px-2 pb-1">
				<SidebarRow onClick={onBack} aria-label="Back to pages">
					<ArrowLeft />
					<span className="text-foreground flex-1 truncate">Changes</span>
				</SidebarRow>
			</div>
			<ChangesView />
			<VersionsSection isOpen={isVersionsOpen} onOpenChange={setIsVersionsOpen} />
		</div>
	);
};

interface TReviewSidebarProps {
	/** Unfolds the versions, for the sidebar's history view */
	showVersions: boolean;
	onBack: () => void;
}
