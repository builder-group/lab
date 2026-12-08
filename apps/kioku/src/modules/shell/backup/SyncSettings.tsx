import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, CloudIcon, Input, tellError } from '@/components';
import { cn, errorMessage, fileSize } from '@/lib';
import { useWorkspace, type TUpload } from '../../workspace';
import { actOnSyncNeed } from './BackupBadge';
import { syncLabel } from './sync-view';
import { useSyncView } from './use-sync-view';

/**
 * Backing up, the Backup group of Settings › Versions and backup: a repository's address to connect while there
 * is none, with Connect at the field's end as a Mac's address field has its button, else where the workspace backs up
 * to, then how syncing stands with Stop backing up and Sync now beside it, push buttons together at the trailing
 * end as a row of System Settings has them. A failure to connect is one line in the error color under the field.
 * History's backup badge opens it, so a sync that needs the person offers its action here, such as Choose.
 * Signing in is the Mac's own git setup, so nothing here asks for a password. An address is typed and shown in the
 * system font at a field's size, as macOS's address fields are: it is read and pasted, never lined up as code.
 */
export const SyncSettings: React.FC = () => {
	const workspace = useWorkspace();
	const status = useFeatureState(workspace.versions.$sync);
	if (status.remote == null) {
		return <ConnectForm />;
	}
	return <Connected remote={status.remote} />;
};

const ConnectForm: React.FC = () => {
	const workspace = useWorkspace();
	const upload = useFeatureState(workspace.sync.$upload);
	const url = useFeatureState(workspace.sync.$address);
	const setUrl = (next: string): void => workspace.sync.$address.set(next);
	const [isBusy, setIsBusy] = React.useState(false);
	const [isStopping, setIsStopping] = React.useState(false);
	const [error, setError] = React.useState<string | null>(null);
	const hintId = React.useId();

	const connect = async (): Promise<void> => {
		if (url.trim() === '' || isBusy) {
			return;
		}
		setIsBusy(true);
		setError(null);
		try {
			await workspace.sync.connect(url);
			setUrl('');
		} catch (e) {
			setError(errorMessage(e));
		} finally {
			setIsBusy(false);
			setIsStopping(false);
		}
	};

	const stop = (): void => {
		setIsStopping(true);
		void workspace.sync.stopConnecting().catch((e: unknown) => {
			setIsStopping(false);
			tellError("Couldn't stop connecting", e);
		});
	};

	return (
		<div className="flex flex-col gap-3">
			<p className="text-muted text-sm">
				Back up this workspace to a private repository, such as a new, empty one on GitHub. Your
				other devices sync through it.
			</p>
			<div className="flex items-center gap-2">
				<Input
					value={url}
					disabled={isBusy}
					onChange={(e) => setUrl(e.target.value)}
					onKeyDown={(e) => e.key === 'Enter' && void connect()}
					placeholder="https://github.com/you/notes.git"
					aria-label="Repository address"
					aria-describedby={hintId}
					aria-invalid={error != null ? true : undefined}
					className="min-w-0 flex-1"
				/>
				<Button
					variant="solid"
					intent="primary"
					size="regular"
					disabled={url.trim() === '' || isBusy}
					onClick={() => void connect()}
				>
					{isBusy ? 'Connecting…' : 'Connect'}
				</Button>
			</div>
			{/* A failure is one quiet line under the field it is about, as macOS's forms say it */}
			{error != null && !isBusy ? (
				<p role="alert" className="text-error-ink -mt-1.5 text-xs select-text">
					{error}
				</p>
			) : null}
			<p id={hintId} className="text-muted text-xs">
				Kioku signs in the way this Mac already does for GitHub and other hosts, such as with the
				Keychain or an SSH key. It keeps no passwords.
			</p>
			{isBusy ? (
				<div className="flex items-center gap-2">
					<p role="status" className="text-muted flex-1 text-sm tabular-nums">
						{isStopping ? 'Stopping…' : uploadWords(upload)}
					</p>
					<Button variant="solid" size="regular" disabled={isStopping} onClick={stop}>
						Stop
					</Button>
				</div>
			) : null}
		</div>
	);
};

/** "Uploading 3.1 GB… 40%", or what comes before the upload starts */
function uploadWords(upload: TUpload | null): string {
	if (upload == null) {
		return 'Checking the repository…';
	}
	const size = fileSize(upload.bytes);
	if (upload.percent == null) {
		return `Getting ${size} ready to upload…`;
	}
	return `Uploading ${size}… ${upload.percent}%`;
}

const Connected: React.FC<{ remote: string }> = (props) => {
	const { remote } = props;
	const workspace = useWorkspace();
	const view = useSyncView();
	const isNeeded = view?.tone === 'needs';
	const stop = (): void => {
		void workspace.sync.stop().catch((error: unknown) => {
			tellError("Couldn't stop backing up", error);
		});
	};
	return (
		<div className="flex flex-col gap-3">
			<div className="bg-fill-subtle flex items-center gap-2 rounded px-2.5 py-2">
				<CloudIcon className="text-subtle size-(--icon-sm) shrink-0" />
				<span
					className="text-base-content min-w-0 flex-1 truncate text-sm select-text"
					title={remote}
				>
					{remote}
				</span>
			</div>
			{/*
			 * How it stands on the left and the buttons together at the trailing end, the one that syncs last, as a row
			 * of System Settings has its label and its controls
			 */}
			<div className="flex items-center gap-3">
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					{view != null ? (
						<>
							<p
								className={cn(
									'text-sm font-medium',
									isNeeded ? 'text-error-ink' : 'text-base-content'
								)}
							>
								{syncLabel(view)}
							</p>
							{view.detail !== remote ? (
								<p className="text-muted text-sm select-text">{view.detail}</p>
							) : null}
						</>
					) : null}
				</div>
				<div className="flex shrink-0 gap-2">
					<Button variant="solid" size="regular" onClick={stop}>
						Stop backing up
					</Button>
					{/* What the person has to do, such as Choose for a conflict, else syncing again */}
					{view?.need != null &&
					view.need !== 'signIn' &&
					view.need !== 'failed' &&
					view.action != null ? (
						<Button variant="solid" size="regular" onClick={() => actOnSyncNeed(workspace, view)}>
							{view.action}
						</Button>
					) : (
						<Button
							variant="solid"
							size="regular"
							disabled={view?.tone === 'syncing'}
							onClick={() => void workspace.sync.sync()}
						>
							{isNeeded ? 'Try again' : 'Sync now'}
						</Button>
					)}
				</div>
			</div>
		</div>
	);
};
