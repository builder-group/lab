import { Ellipsis } from 'lucide-react';
import React from 'react';
import {
	Button,
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuTrigger
} from '@/components';
import { pageTitle, useWorkspace } from '../workspace';
import { ChangesView } from './ChangesView';
import { HistoryView } from './HistoryView';
import { discardAll } from './review-actions';
import type { TReviewItem } from './review-items';
import { useHistory } from './use-history';
import { useReviewItems } from './use-review-data';
import { VersionSettingsDialog } from './VersionSettingsDialog';

/** The two parts of the sidebar's Versions tab */
export type TVersionsPart = 'changes' | 'history';

/**
 * The sidebar's Versions tab, always of the whole workspace: Changes, what isn't in a version yet like VS Code's
 * source control, or History, the versions by day. Each takes the tab's whole height under a title like Home's
 * Favorites and Pages, whose end holds the way to the other part.
 */
export const VersionsTab: React.FC<TVersionsTabProps> = (props) => {
	const { part, onPartChange } = props;
	const items = useReviewItems();
	// Loaded beside Changes too, so History shows at once and Changes can say when the last version was made
	const history = useHistory();
	const label = part === 'changes' ? 'Changes' : 'History';
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<PartTitle
				part={part}
				changes={items.length}
				menu={<VersionsMenu discardable={part === 'changes' ? items : []} />}
				onPartChange={onPartChange}
			/>
			<section aria-label={label} className="flex min-h-0 flex-1 flex-col">
				{part === 'changes' ? (
					<ChangesView
						items={items}
						lastVersion={history.versions == null ? undefined : (history.versions[0] ?? null)}
					/>
				) : (
					<HistoryView history={history} />
				)}
			</section>
		</div>
	);
};

interface TVersionsTabProps {
	part: TVersionsPart;
	onPartChange: (part: TVersionsPart) => void;
}

/**
 * The part's title in the look of Home's section titles, "Changes 3" or "History". Its end holds the tab's ⋯ on
 * hover, as Notion's section titles do, and one quiet link to the other part, which names how many files wait in
 * Changes so they show from History too. It stays mounted across parts, so the link keeps keyboard focus.
 */
const PartTitle: React.FC<TPartTitleProps> = (props) => {
	const { part, changes, menu, onPartChange } = props;
	const other = part === 'changes' ? 'history' : 'changes';
	return (
		<div className="group/section mt-1 flex h-7 shrink-0 items-center gap-0.5 pr-2.5 pl-4">
			<h2 className="text-muted-foreground-2 flex min-w-0 flex-1 items-center gap-1.5 truncate text-xs font-medium select-none">
				{part === 'changes' ? 'Changes' : 'History'}
				{part === 'changes' ? <Count value={changes} /> : null}
			</h2>
			<div className="opacity-0 transition-opacity duration-100 group-hover/section:opacity-100 has-focus-visible:opacity-100 has-[[data-popup-open]]:opacity-100">
				{menu}
			</div>
			<button
				type="button"
				onClick={() => onPartChange(other)}
				className="text-muted-foreground-2 hover:bg-section hover:text-foreground focus-visible:outline-ring-inset flex h-6 shrink-0 items-center gap-1.5 rounded px-1.5 text-xs font-medium transition-colors duration-100 outline-none select-none"
			>
				{other === 'changes' ? 'Changes' : 'History'}
				{other === 'changes' ? <Count value={changes} /> : null}
			</button>
		</div>
	);
};

interface TPartTitleProps {
	part: TVersionsPart;
	/** How many files wait in Changes */
	changes: number;
	menu: React.ReactNode;
	onPartChange: (part: TVersionsPart) => void;
}

const Count: React.FC<{ value: number }> = (props) => {
	const { value } = props;
	return value > 0 ? (
		<span className="text-muted-foreground-3 font-normal tabular-nums">{value}</span>
	) : null;
};

/**
 * The tab's ⋯ menu: Discard all while Changes has files, behind a confirm, and Version settings, which are rarely
 * changed and so stay out of both parts in a dialog of their own
 */
const VersionsMenu: React.FC<{ discardable: TReviewItem[] }> = (props) => {
	const { discardable } = props;
	const workspace = useWorkspace();
	const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
	const [isConfirming, setIsConfirming] = React.useState(false);
	// Kept while the confirm is open, so the files it names don't change under it
	const [toDiscard, setToDiscard] = React.useState<TReviewItem[]>([]);
	return (
		<>
			<Menu>
				<MenuTrigger render={<IconButton label="More actions" size="2xs" />}>
					<Ellipsis />
				</MenuTrigger>
				<MenuContent align="end" className="w-48">
					{discardable.length > 0 ? (
						<>
							<MenuItem
								intent="danger"
								onClick={() => {
									setToDiscard(discardable);
									setIsConfirming(true);
								}}
							>
								Discard all changes…
							</MenuItem>
							<MenuSeparator />
						</>
					) : null}
					<MenuItem onClick={() => setIsSettingsOpen(true)}>Version settings…</MenuItem>
				</MenuContent>
			</Menu>
			<VersionSettingsDialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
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
