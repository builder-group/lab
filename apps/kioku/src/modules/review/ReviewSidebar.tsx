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
import { useWorkspace } from '../workspace';
import { ChangesView } from './ChangesView';
import { VersionsSection } from './HistoryView';

/**
 * The sidebar's changes, opened from its footer: a row back to the pages with VS Code's ⋯ for settings, what
 * waits for review or a version, and earlier versions folded below, like VS Code's source control with its graph.
 * No tabs: one list, one place.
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
			<div className="flex shrink-0 items-center gap-0.5 px-2 pb-1">
				<SidebarRow onClick={onBack} aria-label="Back to pages" className="min-w-0 flex-1">
					<ArrowLeft />
					<span className="text-foreground flex-1 truncate">Changes</span>
				</SidebarRow>
				<ChangesMenu />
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
