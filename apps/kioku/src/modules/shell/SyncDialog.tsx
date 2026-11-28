import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input
} from '@/components';
import { errorMessage } from '@/environment';
import { relativeTime, useNow } from '@/lib';
import { useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';

/**
 * Where syncing stands, in words for the workspace menu and the footer: `null` without a remote. `isTrouble` when
 * the person has to act, such as after a conflict.
 */
export function useSyncView(): TSyncView | null {
	const { versions } = useWorkspace();
	const sync = useFeatureState(versions.$sync);
	const state = useFeatureState(versions.$syncState);
	const now = useNow(30_000);
	if (sync.remote == null) {
		return null;
	}
	const waiting =
		sync.ahead > 0 ? `${sync.ahead} ${sync.ahead === 1 ? 'version' : 'versions'} to upload` : null;
	switch (state.kind) {
		case 'syncing':
			return { label: 'Syncing…', detail: sync.remote, isTrouble: false };
		case 'offline':
			return {
				label: waiting != null ? `Offline · ${waiting}` : 'Offline',
				detail: state.message,
				isTrouble: false
			};
		case 'conflict':
			return { label: 'Changed on another device', detail: state.message, isTrouble: true };
		case 'failed':
			return { label: "Couldn't sync", detail: state.message, isTrouble: true };
		case 'synced':
			return {
				label: waiting ?? `Synced ${relativeTime(state.at, Math.max(now, state.at))}`,
				detail: sync.remote,
				isTrouble: false
			};
		case 'idle':
			// Every version here is on the remote as far as this Mac last saw it
			return { label: waiting ?? 'Synced', detail: sync.remote, isTrouble: false };
	}
}

export interface TSyncView {
	label: string;
	/** The remote, or what went wrong */
	detail: string;
	isTrouble: boolean;
}

/** Back up: connects an empty git repository as the remote and syncs to it */
export const BackupDialog: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.$isBackupOpen);
	const onClose = (): void => shell.$isBackupOpen.set(false);
	const workspace = useWorkspace();
	const state = useFeatureState(workspace.versions.$syncState);
	const [url, setUrl] = React.useState('');
	const [isBusy, setIsBusy] = React.useState(false);
	const [error, setError] = React.useState<string | null>(null);

	const connect = async (): Promise<void> => {
		setIsBusy(true);
		setError(null);
		try {
			await workspace.versions.connect(url);
			if (workspace.versions.$syncState.get().kind === 'synced') {
				onClose();
			}
		} catch (e) {
			setError(errorMessage(e));
		} finally {
			setIsBusy(false);
		}
	};

	const failure =
		state.kind === 'failed' || state.kind === 'offline' || state.kind === 'conflict'
			? state.message
			: error;
	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Back up to a git repository</DialogTitle>
				</DialogHeader>
				<DialogBody>
					<Input
						autoFocus
						size="base"
						value={url}
						onChange={(e) => setUrl(e.target.value)}
						onKeyDown={(e) => e.key === 'Enter' && void connect()}
						placeholder="git@github.com:you/notes.git"
						aria-label="Repository address"
						font="mono"
					/>
					{failure != null && !isBusy ? (
						<p className="bg-destructive-soft text-destructive mt-2 rounded-md px-2.5 py-2 text-xs">
							{failure}
						</p>
					) : null}
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" size="base" onClick={onClose}>
						Cancel
					</Button>
					<Button
						variant="solid"
						intent="accent"
						size="base"
						disabled={url.trim() === '' || isBusy}
						onClick={() => void connect()}
					>
						{isBusy ? 'Connecting…' : 'Connect'}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};
