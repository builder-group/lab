import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	Chip,
	CloudAlertIcon,
	CloudCheckIcon,
	CloudOffIcon,
	CloudSyncIcon,
	CloudUploadIcon,
	Tooltip,
	type TIcon
} from '@/components';
import { useNow } from '@/hooks';
import { cn, shortAge } from '@/lib';
import { useWorkspace, type WorkspaceCx } from '../../workspace';
import type { ShellCx } from '../ShellCx';
import { syncLabel, type TSyncView } from './sync-view';
import { useSyncView } from './use-sync-view';

/**
 * How the backup stands, on the right of History's header: a cloud and how long ago the last version was backed up,
 * "2m", with the details on hover. Its icon changes while syncing and offline, and turns red when the backup needs
 * the person. A click opens Settings › Versions and backup, where its action is. Without a backup there is no badge: the setup
 * card, the workspace menu and Settings › Versions and backup offer one.
 */
export const BackupBadge: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const view = useSyncView();
	// Versions saved here and not backed up yet show a cloud with its arrow until the next sync
	const isWaiting = useFeatureState(workspace.versions.$sync).ahead > 0;
	const now = useNow(30_000);
	if (view == null) {
		return null;
	}
	const look: TBadgeLook = view.tone === 'synced' && isWaiting ? 'waiting' : view.tone;
	const { icon: Icon, className } = LOOK[look];
	const age =
		view.tone === 'synced' && view.at != null ? shortAge(view.at, Math.max(now, view.at)) : null;
	return (
		<Tooltip
			side="right"
			className="max-w-80"
			content={
				<span className="flex flex-col">
					<span>{syncLabel(view)}</span>
					<span className="text-subtle font-normal">{view.detail}</span>
				</span>
			}
		>
			<Button
				variant="ghost"
				size="auto"
				aria-label={`Backup: ${syncLabel(view)}`}
				data-state={view.tone}
				onClick={() => shell.openSettings('sync')}
				className={cn(
					// size: a quiet status in a section's heading, as tall as a regular control so it lines up with the heading's text
					'text-subtle focus-visible:outline-ring-inset flex h-(--h-control-regular) gap-1 px-1 text-xs tabular-nums',
					className
				)}
			>
				<Icon className="size-(--icon-sm)" />
				{age != null ? <span>{age}</span> : null}
			</Button>
		</Tooltip>
	);
};

type TBadgeLook = TSyncView['tone'] | 'waiting';

const LOOK: Record<TBadgeLook, { icon: TIcon; className?: string }> = {
	synced: { icon: CloudCheckIcon },
	waiting: { icon: CloudUploadIcon },
	syncing: { icon: CloudSyncIcon, className: 'animate-pulse' },
	offline: { icon: CloudOffIcon },
	needs: { icon: CloudAlertIcon, className: 'text-error-ink hover:text-error-ink' }
};

/** What a sync that needs the person asks of them, from Settings › Versions and backup */
export function actOnSyncNeed(workspace: WorkspaceCx, view: TSyncView): void {
	switch (view.need) {
		case 'conflict':
			workspace.tabs.openReview({ kind: 'conflict', path: null });
			break;
		case 'unsaved':
			void workspace.sync.saveAndSync();
			break;
		default:
			void workspace.sync.sync();
	}
}

/** The branch versions are saved on, like the chip at the version graph's tip, beside the workspace that switches it */
export const BranchChip: React.FC<{ branch: string }> = (props) => {
	const { branch } = props;
	return (
		<Tooltip content="Versions are saved on this branch" side="top">
			<span aria-label={`Branch ${branch}`} className="flex max-w-24">
				<Chip title={branch} isMuted className="max-w-full" />
			</span>
		</Tooltip>
	);
};

/**
 * The color of each state that needs the person, shared by the dots on the sidebar's page rows and the Versions
 * tab's dot
 */
export const STATE_DOT: Record<'trouble' | 'yours', string> = {
	trouble: 'bg-error',
	yours: 'bg-faint'
};
