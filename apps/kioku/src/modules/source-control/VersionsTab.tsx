import React from 'react';
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	EllipsisIcon,
	EmptyState,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	ResizeRail,
	SidebarSection
} from '@/components';
import { cn } from '@/lib';
import { useIsReadOnly, useWorkspace } from '../workspace';
import { ChangesView, SaveVersion } from './changes/ChangesView';
import { discardAll, discardAllWarning } from './changes/review-actions';
import { HistoryView } from './history/HistoryView';
import { useHistory } from './history/use-history';
import type { TReviewItem } from './review-items';
import { useReviewItems } from './use-review-data';

/**
 * The Versions sidebar, always of the whole workspace, its sections stacked as VS Code stacks Source Control above
 * Timeline: Changes, what isn't in a version yet, ending in Save version, then History, the versions by day. Each
 * folds like Notion's sections, with its title on the left and its count or `historyBadge` on the right, and its ⋯ on
 * hover. While both are expanded, the edge between them sets how much Changes may take, about half at first, kept per
 * device.
 */
export const VersionsTab: React.FC<TVersionsTabProps> = (props) => {
	const {
		isChangesOpen,
		onChangesOpenChange,
		isHistoryOpen,
		onHistoryOpenChange,
		changesHeight,
		onChangesResize,
		historyBadge
	} = props;
	const items = useReviewItems();
	const history = useHistory();
	const isReadOnly = useIsReadOnly();
	const boxRef = React.useRef<HTMLDivElement>(null);
	const changesRef = React.useRef<HTMLElement>(null);
	const [boxHeight, setBoxHeight] = React.useState(0);
	const [shownHeight, setShownHeight] = React.useState(0);
	const hasChanges = items.length > 0;
	const isSplit = hasChanges && isChangesOpen && isHistoryOpen;

	// The heights the edge between the sections works from, followed as the window and the list change them
	React.useLayoutEffect(() => {
		const box = boxRef.current;
		const changes = changesRef.current;
		if (box == null || changes == null) {
			return;
		}
		const observer = new ResizeObserver(() => {
			setBoxHeight(box.clientHeight);
			setShownHeight(changes.offsetHeight);
		});
		observer.observe(box);
		observer.observe(changes);
		return () => observer.disconnect();
	}, [hasChanges]);

	const maxHeight = Math.max(CHANGES_MIN, boxHeight - HISTORY_MIN);
	return (
		<div ref={boxRef} className="flex min-h-0 flex-1 flex-col">
			{/* The whole of Changes stays while nothing waits, so its first change moves neither Save version nor History */}
			<section
				ref={changesRef}
				aria-label="Changes"
				style={
					isSplit && changesHeight != null
						? { maxHeight: Math.max(CHANGES_MIN, changesHeight) }
						: undefined
				}
				className={cn(
					'relative flex min-h-0 flex-col',
					isChangesOpen && !isHistoryOpen ? 'flex-1' : 'shrink-0',
					// size: Changes' share of a split panel until its rail is dragged
					isSplit && changesHeight == null && 'max-h-[55%]'
				)}
			>
				<SidebarSection
					label="Changes"
					count={hasChanges ? items.length : undefined}
					isOpen={isChangesOpen}
					onToggle={onChangesOpenChange}
					action={hasChanges && !isReadOnly ? <ChangesMenu items={items} /> : undefined}
					className="mx-2.5"
				/>
				{isChangesOpen ? (
					hasChanges ? (
						<ChangesView items={items} />
					) : (
						<EmptyState
							variant="list"
							title="No changes"
							className="flex h-(--row-h) items-center px-4.5 py-0"
						/>
					)
				) : null}
				{/* Under the list, which scrolls above it, so it stays in view however many changes wait */}
				<div className="shrink-0 px-2.5 pt-2 pb-1">
					<SaveVersion isDisabled={!hasChanges || isReadOnly} />
				</div>
				{isSplit ? (
					<ResizeRail
						edge="bottom"
						label="Resize Changes"
						size={shownHeight}
						min={CHANGES_MIN}
						max={maxHeight}
						onResize={(next) => onChangesResize(next, false)}
						onResizeEnd={(next) => onChangesResize(next, true)}
					/>
				) : null}
			</section>
			<section
				aria-label="History"
				className={cn('flex min-h-0 flex-col', isHistoryOpen ? 'flex-1' : 'shrink-0')}
			>
				<SidebarSection
					label="History"
					isOpen={isHistoryOpen}
					onToggle={onHistoryOpenChange}
					action={<HistoryMenu />}
					badge={historyBadge}
					className="mx-2.5 mt-2"
				/>
				{isHistoryOpen ? <HistoryView history={history} /> : null}
			</section>
		</div>
	);
};

interface TVersionsTabProps {
	isChangesOpen: boolean;
	onChangesOpenChange: (isOpen: boolean) => void;
	isHistoryOpen: boolean;
	onHistoryOpenChange: (isOpen: boolean) => void;
	/** The most Changes takes while both sections are expanded, `null` for about half */
	changesHeight: number | null;
	onChangesResize: (height: number, isDone: boolean) => void;
	/** On the right of History's header, how the backup stands */
	historyBadge?: React.ReactNode;
}

// Changes keeps its header, a row and Save version, History its header and a day's first rows
const CHANGES_MIN = 116;
const HISTORY_MIN = 120;

/** History's ⋯: Version settings, which open in Settings › Workspace */
const HistoryMenu: React.FC = () => {
	const { tabs } = useWorkspace();
	return (
		<Menu>
			<MenuTrigger render={<IconButton label="More actions" />}>
				<EllipsisIcon />
			</MenuTrigger>
			<MenuContent align="end" className="w-(--w-menu-sm)">
				<MenuItem onClick={() => tabs.openSettings('sync', { focus: 'versions' })}>
					Version settings…
				</MenuItem>
			</MenuContent>
		</Menu>
	);
};

/** Changes' ⋯: Discard all, behind its confirm */
const ChangesMenu: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const [isConfirming, setIsConfirming] = React.useState(false);
	return (
		<>
			<Menu>
				<MenuTrigger render={<IconButton label="More actions" />}>
					<EllipsisIcon />
				</MenuTrigger>
				<MenuContent align="end" className="w-(--w-menu-sm)">
					<MenuItem intent="error" onClick={() => setIsConfirming(true)}>
						Discard all changes…
					</MenuItem>
				</MenuContent>
			</Menu>
			<DiscardAllDialog items={items} open={isConfirming} onOpenChange={setIsConfirming} />
		</>
	);
};

/**
 * The confirm of Discard all changes, which names the new pages it deletes, for Changes' ⋯ and ⌘K alike. The changes
 * it names are those as it opens, kept while it is open, so they don't change under it.
 */
export const DiscardAllDialog: React.FC<TDiscardAllDialogProps> = (props) => {
	const { items, open, onOpenChange } = props;
	const workspace = useWorkspace();
	const [toDiscard, setToDiscard] = React.useState<TReviewItem[]>(items);
	const [wasOpen, setWasOpen] = React.useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) {
			setToDiscard(items);
		}
	}
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-sm">
				<DialogHeader>
					<DialogTitle>
						{toDiscard.length === 1
							? `Discard changes to ${workspace.tree.pageTitle(toDiscard[0]?.path ?? '')}?`
							: `Discard changes to ${toDiscard.length} files?`}
					</DialogTitle>
					<DialogDescription>
						{discardAllWarning(toDiscard, {
							isPage: (path) => workspace.tree.isPage(path),
							title: (path) => workspace.tree.pageTitle(path)
						})}
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
					<Button
						variant="default"
						intent="error"
						onClick={() => {
							onOpenChange(false);
							void discardAll(workspace, toDiscard);
						}}
					>
						Discard all
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};

interface TDiscardAllDialogProps {
	/** The changes waiting, which it discards */
	items: TReviewItem[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
}
