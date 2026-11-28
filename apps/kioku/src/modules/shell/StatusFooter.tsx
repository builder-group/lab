import { useFeatureState } from 'feature-react/state';
import { Cloud, CloudOff } from 'lucide-react';
import React from 'react';
import { Kbd, SidebarRow, Tooltip } from '@/components';
import { cn, useNow } from '@/lib';
import { toReviewCount, useReviewGroups } from '../review';
import { useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';
import { useSyncView } from './SyncDialog';

/**
 * The sidebar's foot: one line in the words the top bar and the rows' dots use. In order: changes to review, sync
 * trouble, edits that have waited long for a version, a workspace only on this Mac, then how syncing stands. A
 * line about changes opens Changes. Each state that needs the person has one colour, the same as its dot on a
 * page's row.
 */
export const StatusFooter: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const groups = useReviewGroups();
	const sync = useFeatureState(workspace.versions.$sync);
	const syncView = useSyncView();
	useFeatureState(shell.$unversionedSince);
	const now = useNow(30_000);
	const toReview = toReviewCount(groups);
	const yours = groups.find((g) => g.kind === 'yours')?.items.length ?? 0;
	const showChanges = (): void => shell.showView('changes');

	const line = ((): TFooterLine | null => {
		if (toReview > 0) {
			return {
				state: 'review',
				label: `${toReview} to review`,
				shortcut: '⇧⌘G',
				run: showChanges
			};
		}
		if (syncView?.isTrouble === true) {
			return {
				state: 'trouble',
				label: syncView.label,
				tooltip: syncView.detail,
				action: 'Retry',
				run: () => void workspace.versions.sync()
			};
		}
		if (yours > 0 && shell.isVersionOverdue(now)) {
			return {
				state: 'yours',
				label: 'Not in a version yet',
				tooltip: `${yours} ${yours === 1 ? 'page has' : 'pages have'} edits to save as a version`,
				shortcut: '⇧⌘G',
				run: showChanges
			};
		}
		if (sync.remote == null && sync.ahead > 0) {
			return {
				state: 'local',
				label: 'Only on this Mac',
				action: 'Back up',
				run: () => shell.$isBackupOpen.set(true)
			};
		}
		if (syncView != null) {
			return {
				state: 'synced',
				label: syncView.label,
				tooltip: syncView.detail,
				action: 'Sync now',
				run: () => void workspace.versions.sync()
			};
		}
		return null;
	})();

	// Named only off the main branch, so the usual case shows nothing about git
	const branch = sync.isDefaultBranch ? null : sync.branch;
	if (line == null && branch == null) {
		return null;
	}
	const row =
		line == null ? null : (
			<SidebarRow
				onClick={line.run}
				className={cn((line.state === 'review' || line.state === 'trouble') && 'text-foreground')}
			>
				<span className="flex size-3.5 shrink-0 items-center justify-center">
					{line.state === 'local' ? (
						<CloudOff />
					) : line.state === 'synced' ? (
						<Cloud />
					) : (
						<span className={cn('size-1.5 rounded-full', STATE_DOT[line.state])} />
					)}
				</span>
				<span className="flex-1 truncate">{line.label}</span>
				{line.action != null ? (
					<span
						className={cn(
							'text-muted-foreground-2 group-hover/row:text-foreground text-xs',
							// Syncing needs nothing from the person, so its action shows on hover only
							line.state === 'synced' && 'opacity-0 group-hover/row:opacity-100',
							// Beside the branch there's room for the label only, so the action takes its place on hover
							branch != null && 'hidden group-hover/row:inline'
						)}
					>
						{line.action}
					</span>
				) : null}
				{line.shortcut != null ? (
					<Kbd
						variant="chip"
						className="opacity-0 transition-opacity duration-100 group-hover/row:opacity-100"
					>
						{line.shortcut}
					</Kbd>
				) : null}
			</SidebarRow>
		);
	return (
		<footer className="border-border-1 flex shrink-0 items-center gap-1 border-t-[0.5px] p-2">
			<div className="min-w-0 flex-1">
				{line?.tooltip != null && row != null ? (
					<Tooltip content={line.tooltip} side="top" className="max-w-80">
						{row}
					</Tooltip>
				) : (
					row
				)}
			</div>
			{branch != null ? <BranchChip branch={branch} /> : null}
		</footer>
	);
};

/** The branch versions are saved on, like the chip at the version graph's tip. Switching is in the workspace menu. */
const BranchChip: React.FC<{ branch: string }> = (props) => {
	const { branch } = props;
	return (
		<Tooltip content="Versions are saved on this branch. Switch in the workspace menu." side="top">
			<span
				aria-label={`Branch ${branch}`}
				className="bg-secondary text-muted-foreground-1 border-border-2 max-w-24 shrink-0 truncate rounded border-[0.5px] px-1.5 text-[11px] leading-4"
			>
				{branch}
			</span>
		</Tooltip>
	);
};

type TFooterState = 'review' | 'trouble' | 'yours' | 'local' | 'synced';

interface TFooterLine {
	state: TFooterState;
	label: string;
	/** A word at the end saying what a click does */
	action?: string;
	shortcut?: string;
	tooltip?: string;
	run: () => void;
}

/** The colour of each state, shared with the dots on the sidebar's page rows */
export const STATE_DOT: Record<Exclude<TFooterState, 'local' | 'synced'>, string> = {
	// One calm neutral for anything waiting for review, darker than the grey of your own edits
	review: 'bg-muted-foreground-1',
	trouble: 'bg-destructive',
	yours: 'bg-muted-foreground-3'
};
