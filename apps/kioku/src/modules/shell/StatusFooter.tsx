import { useFeatureState } from 'feature-react/state';
import { CloudOff } from 'lucide-react';
import React from 'react';
import { Kbd, SidebarRow, Tooltip } from '@/components';
import { cn, useNow } from '@/lib';
import { toReviewCount, useReviewGroups } from '../review';
import { useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';
import { useSyncView } from './SyncDialog';

/**
 * The sidebar's foot: one line, only while something needs the person. In order: changes to review, sync
 * trouble, edits that have waited long for a version, then a workspace that is only on this Mac. Each state has
 * one colour, the same as its dot on the page's row.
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
				run: () => void workspace.versions.sync()
			};
		}
		if (yours > 0 && shell.isVersionOverdue(now)) {
			return {
				state: 'yours',
				label: `${yours} ${yours === 1 ? 'edit' : 'edits'} not in a version`,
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
		return null;
	})();

	if (line == null) {
		return null;
	}
	const row = (
		<SidebarRow
			onClick={line.run}
			className={cn(line.state !== 'local' && line.state !== 'yours' && 'text-foreground')}
		>
			<span className="flex size-3.5 shrink-0 items-center justify-center">
				{line.state === 'local' ? (
					<CloudOff />
				) : (
					<span className={cn('size-1.5 rounded-full', STATE_DOT[line.state])} />
				)}
			</span>
			<span className="flex-1 truncate">{line.label}</span>
			{line.action != null ? (
				<span className="text-muted-foreground-2 group-hover/row:text-foreground text-xs">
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
		<footer className="border-border-1 shrink-0 border-t-[0.5px] p-2">
			{line.tooltip != null ? (
				<Tooltip content={line.tooltip} side="top" className="max-w-80">
					{row}
				</Tooltip>
			) : (
				row
			)}
		</footer>
	);
};

type TFooterState = 'review' | 'trouble' | 'yours' | 'local';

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
export const STATE_DOT: Record<Exclude<TFooterState, 'local'>, string> = {
	review: 'bg-suggestion',
	trouble: 'bg-destructive',
	yours: 'bg-muted-foreground-3'
};
