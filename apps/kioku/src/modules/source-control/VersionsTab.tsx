import React from 'react';
import {
	Button,
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	EllipsisIcon,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	SidebarSection
} from '@/components';
import { cn } from '@/lib';
import { pageTitle, useWorkspace } from '../workspace';
import { ChangesView } from './ChangesView';
import { HistoryView } from './HistoryView';
import { discardAll } from './review-actions';
import type { TReviewItem } from './review-items';
import { useHistory } from './use-history';
import { useReviewItems } from './use-review-data';
import { VersionSettingsDialog } from './VersionSettingsDialog';

/**
 * The Versions sidebar, always of the whole workspace, its sections stacked as VS Code stacks Source Control above
 * Timeline: Changes, what isn't in a version yet, while there is any, folding like Notion's sections, then History,
 * the versions by day. Each has a title like Home's Favorites and Pages, with its ⋯ on hover. Changes takes at most
 * about half the height, so History always shows below it.
 */
export const VersionsTab: React.FC<TVersionsTabProps> = (props) => {
	const { isChangesOpen, onChangesOpenChange } = props;
	const items = useReviewItems();
	const history = useHistory();
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{items.length > 0 ? (
				<section
					aria-label="Changes"
					className={cn('flex min-h-0 shrink-0 flex-col', isChangesOpen && 'max-h-[55%]')}
				>
					<SidebarSection
						label="Changes"
						count={items.length}
						isOpen={isChangesOpen}
						onToggle={onChangesOpenChange}
						action={<ChangesMenu items={items} />}
						className="mx-2"
					/>
					{isChangesOpen ? <ChangesView items={items} /> : null}
				</section>
			) : null}
			<section aria-label="History" className="flex min-h-0 flex-1 flex-col">
				<SidebarSection
					label="History"
					action={<HistoryMenu />}
					className={cn('mx-2', items.length > 0 && 'mt-2')}
				/>
				<HistoryView history={history} />
			</section>
		</div>
	);
};

interface TVersionsTabProps {
	isChangesOpen: boolean;
	onChangesOpenChange: (isOpen: boolean) => void;
}

/** History's ⋯: Version settings, which are rarely changed and so stay in a dialog of their own */
const HistoryMenu: React.FC = () => {
	const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
	return (
		<>
			<Menu>
				<MenuTrigger render={<IconButton label="More actions" size="2xs" />}>
					<EllipsisIcon />
				</MenuTrigger>
				<MenuContent align="end" className="w-(--w-menu-sm)">
					<MenuItem onClick={() => setIsSettingsOpen(true)}>Version settings…</MenuItem>
				</MenuContent>
			</Menu>
			<VersionSettingsDialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
		</>
	);
};

/** Changes' ⋯: Discard all, behind a confirm */
const ChangesMenu: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const workspace = useWorkspace();
	const [isConfirming, setIsConfirming] = React.useState(false);
	// Kept while the confirm is open, so the files it names don't change under it
	const [toDiscard, setToDiscard] = React.useState<TReviewItem[]>([]);
	return (
		<>
			<Menu>
				<MenuTrigger render={<IconButton label="More actions" size="2xs" />}>
					<EllipsisIcon />
				</MenuTrigger>
				<MenuContent align="end" className="w-(--w-menu-sm)">
					<MenuItem
						intent="danger"
						onClick={() => {
							setToDiscard(items);
							setIsConfirming(true);
						}}
					>
						Discard all changes…
					</MenuItem>
				</MenuContent>
			</Menu>
			<Dialog open={isConfirming} onOpenChange={setIsConfirming}>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>
							{toDiscard.length === 1
								? `Discard changes to ${pageTitle(toDiscard[0]?.path ?? '')}?`
								: `Discard changes to ${toDiscard.length} files?`}
						</DialogTitle>
					</DialogHeader>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setIsConfirming(false)}>
							Cancel
						</Button>
						<Button
							variant="solid"
							intent="danger"
							onClick={() => {
								setIsConfirming(false);
								void discardAll(workspace, toDiscard);
							}}
						>
							Discard all
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
};
