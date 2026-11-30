import { useFeatureState } from 'feature-react/state';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import React from 'react';
import { SidebarRow, Tooltip } from '@/components';
import { cn } from '@/lib';
import { useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';
import type { TSyncView } from './sync-view';
import { useSyncView } from './use-sync-view';

/**
 * How backing up stands, at the top of the Versions sidebar: a sync that needs the person, a workspace only on this
 * Mac with Back up, or "Backed up" with "2 min ago" at its end, "Syncing…" or "Offline, will retry". A quiet action,
 * such as Sync now, shows on hover in place of the time, so the line never cuts its words, and one that needs the
 * person goes where they act. What waits for a version shows in Changes below it, so this line leaves it out.
 */
export const SyncLine: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const sync = useFeatureState(workspace.versions.$sync);
	const syncView = useSyncView();

	const line = ((): TSyncLine | null => {
		if (syncView?.tone === 'needs') {
			return {
				state: 'trouble',
				label: syncView.label,
				tooltip: syncView.detail,
				action: syncView.action ?? undefined,
				run: () => act(syncView)
			};
		}
		if (sync.remote == null) {
			return {
				state: 'local',
				label: 'Only on this Mac',
				action: 'Back up…',
				run: () => shell.openSettings('sync')
			};
		}
		if (syncView != null) {
			return {
				state:
					syncView.tone === 'syncing' || syncView.tone === 'offline' ? syncView.tone : 'synced',
				label: syncView.label,
				when: syncView.when ?? undefined,
				tooltip: syncView.detail,
				action: syncView.action ?? undefined,
				run: () => void workspace.sync.sync()
			};
		}
		return null;
	})();

	// What a sync that needs the person asks of them
	function act(view: TSyncView): void {
		const state = workspace.sync.$state.get();
		switch (view.need) {
			case 'conflict':
				workspace.openReview({ kind: 'conflict', path: null });
				break;
			case 'unsaved':
				void workspace.sync.saveAndSync();
				break;
			case 'review':
				if (state.kind === 'review' && state.paths[0] != null) {
					workspace.openReview({ kind: 'outside', path: state.paths[0] });
				} else {
					shell.showChanges();
				}
				break;
			default:
				shell.openSettings('sync');
		}
	}

	if (line == null) {
		return null;
	}
	const row = (
		<SidebarRow onClick={line.run} className={cn(line.state === 'trouble' && 'text-foreground')}>
			<span className="flex size-3.5 shrink-0 items-center justify-center">
				{line.state === 'local' || line.state === 'offline' ? (
					<CloudOff />
				) : line.state === 'synced' ? (
					<Cloud />
				) : line.state === 'syncing' ? (
					<RefreshCw className="animate-spin [animation-duration:2s]" />
				) : (
					<span className={cn('size-1.5 rounded-full', STATE_DOT.trouble)} />
				)}
			</span>
			<span className="flex-1 truncate">{line.label}</span>
			{line.when != null ? (
				<span
					className={cn(
						'text-muted-foreground-2 shrink-0 text-xs',
						line.action != null && 'group-hover/row:hidden'
					)}
				>
					{' '}
					{line.when}
				</span>
			) : null}
			{line.action != null ? (
				<span
					className={cn(
						'text-muted-foreground-2 group-hover/row:text-foreground shrink-0 text-xs',
						// Syncing needs nothing from the person, so its action shows on hover only, and takes no room
						// from the line until then
						(line.state === 'synced' || line.state === 'offline') && 'hidden group-hover/row:inline'
					)}
				>
					{line.action}
				</span>
			) : null}
		</SidebarRow>
	);
	return line.tooltip != null ? (
		<Tooltip content={line.tooltip} side="right" className="max-w-80">
			{row}
		</Tooltip>
	) : (
		row
	);
};

/** The branch versions are saved on, like the chip at the version graph's tip, beside the workspace that switches it */
export const BranchChip: React.FC<{ branch: string }> = (props) => {
	const { branch } = props;
	return (
		<Tooltip content="Versions are saved on this branch" side="top">
			<span
				aria-label={`Branch ${branch}`}
				className="bg-secondary text-muted-foreground-1 border-border-2 max-w-24 shrink-0 truncate rounded border-[0.5px] px-1.5 text-[11px] leading-4"
			>
				{branch}
			</span>
		</Tooltip>
	);
};

type TSyncState = 'trouble' | 'local' | 'synced' | 'syncing' | 'offline';

interface TSyncLine {
	state: TSyncState;
	label: string;
	/** When it last happened, "2 min ago", at the end of the line in place of the action until hovered */
	when?: string;
	/** A word at the end saying what a click does */
	action?: string;
	tooltip?: string;
	run: () => void;
}

/**
 * The colour of each state that needs the person, shared by the dots on the sidebar's page rows, the Versions tab's
 * dot and the sync line
 */
export const STATE_DOT: Record<'review' | 'trouble' | 'yours', string> = {
	// One calm neutral for anything waiting for review, darker than the grey of your own edits
	review: 'bg-muted-foreground-1',
	trouble: 'bg-destructive',
	yours: 'bg-muted-foreground-3'
};
