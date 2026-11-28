import { useFeatureState } from 'feature-react/state';
import { ArrowLeft, Ellipsis } from 'lucide-react';
import React from 'react';
import {
	IconButton,
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuGroup,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuTrigger,
	SidebarRow
} from '@/components';
import { IDLE_MINUTES, type TIdleMinutes } from '../versions/VersionsCx';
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

/** Settings of Changes, which are rarely changed and so stay out of the list. Kept per workspace on this device. */
const ChangesMenu: React.FC = () => {
	const { versions } = useWorkspace();
	const settings = useFeatureState(versions.$settings);
	return (
		<Menu>
			<MenuTrigger render={<IconButton label="More actions" />}>
				<Ellipsis />
			</MenuTrigger>
			<MenuContent align="end" className="w-56">
				<MenuGroup>
					<MenuLabel>Versions</MenuLabel>
					<MenuRadioGroup
						value={settings.isAutomatic ? 'automatic' : 'manual'}
						onValueChange={(value) => versions.setSettings({ isAutomatic: value === 'automatic' })}
					>
						<MenuRadioItem value="automatic" closeOnClick>
							Automatic
						</MenuRadioItem>
						<MenuRadioItem value="manual" closeOnClick>
							Only when I save
						</MenuRadioItem>
					</MenuRadioGroup>
				</MenuGroup>
				{settings.isAutomatic ? (
					<MenuGroup>
						<MenuLabel>After idle for</MenuLabel>
						<MenuRadioGroup
							value={settings.idleMinutes}
							onValueChange={(value) =>
								versions.setSettings({ idleMinutes: value as TIdleMinutes })
							}
						>
							{IDLE_MINUTES.map((minutes) => (
								<MenuRadioItem key={minutes} value={minutes} closeOnClick>
									{minutes} min
								</MenuRadioItem>
							))}
						</MenuRadioGroup>
					</MenuGroup>
				) : null}
				<MenuSeparator />
				<MenuCheckboxItem
					checked={settings.isBackupAfterVersion}
					onCheckedChange={(checked) => versions.setSettings({ isBackupAfterVersion: checked })}
				>
					Back up after each version
				</MenuCheckboxItem>
			</MenuContent>
		</Menu>
	);
};
