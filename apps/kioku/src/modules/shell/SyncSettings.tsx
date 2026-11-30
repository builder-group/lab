import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, CloudIcon, Input, tellError } from '@/components';
import { cn, errorMessage } from '@/lib';
import { useWorkspace, type TUpload } from '../workspace';
import { actOnSyncNeed } from './BackupBadge';
import type { ShellCx } from './ShellCx';
import { syncLabel } from './sync-view';
import { useSyncView } from './use-sync-view';

/**
 * Backing up, the Sync section of Settings: a repository's address to connect while there
 * is none, else where the workspace backs up to, how syncing stands with what to do, Sync now and Stop backing up.
 * History's backup badge opens it, so a sync that needs the person offers its action here, such as Choose.
 * Signing in is the Mac's own git setup, so nothing here asks for a password.
 */
export const SyncSettings: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const status = useFeatureState(workspace.versions.$sync);
	if (status.remote == null) {
		return <ConnectForm />;
	}
	return <Connected remote={status.remote} shell={shell} />;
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
			<Input
				autoFocus
				size="base"
				value={url}
				disabled={isBusy}
				onChange={(e) => setUrl(e.target.value)}
				onKeyDown={(e) => e.key === 'Enter' && void connect()}
				placeholder="https://github.com/you/notes.git"
				aria-label="Repository address"
				aria-describedby={hintId}
				aria-invalid={error != null ? true : undefined}
				font="mono"
			/>
			<p id={hintId} className="text-subtle text-xs">
				Kioku signs in the way this Mac already does for GitHub and other hosts, such as with the
				Keychain or an SSH key. It keeps no passwords.
			</p>
			{error != null && !isBusy ? (
				<p
					role="alert"
					className="bg-error/20 text-error-ink rounded px-2.5 py-2 text-xs select-text"
				>
					{error}
				</p>
			) : null}
			<div className="flex items-center justify-end gap-2">
				{isBusy ? (
					<>
						<p role="status" className="text-muted flex-1 text-sm tabular-nums">
							{isStopping ? 'Stopping…' : uploadWords(upload)}
						</p>
						<Button variant="ghost" size="base" disabled={isStopping} onClick={stop}>
							Stop
						</Button>
					</>
				) : null}
				<Button
					variant="solid"
					intent="primary"
					size="base"
					disabled={url.trim() === '' || isBusy}
					onClick={() => void connect()}
				>
					{isBusy ? 'Connecting…' : 'Connect'}
				</Button>
			</div>
		</div>
	);
};

/** "Uploading 3.1 GB… 40%", or what comes before the upload starts */
function uploadWords(upload: TUpload | null): string {
	if (upload == null) {
		return 'Checking the repository…';
	}
	const size = formatBytes(upload.bytes);
	if (upload.percent == null) {
		return `Getting ${size} ready to upload…`;
	}
	return `Uploading ${size}… ${upload.percent}%`;
}

/** A size as people read it, "3.1 GB" or "820 KB" */
function formatBytes(bytes: number): string {
	const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
	let value = bytes;
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit++;
	}
	return new Intl.NumberFormat('en-GB', {
		style: 'unit',
		unit: units[unit],
		unitDisplay: 'short',
		maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0
	}).format(value);
}

const Connected: React.FC<{ remote: string; shell: ShellCx }> = (props) => {
	const { remote, shell } = props;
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
			<div className="bg-base-content/7 flex items-center gap-2 rounded px-2.5 py-2">
				<CloudIcon className="text-subtle size-(--icon-sm) shrink-0" />
				<span
					className="text-base-content min-w-0 flex-1 truncate font-mono text-xs"
					title={remote}
				>
					{remote}
				</span>
			</div>
			{view != null ? (
				<div className="flex flex-col gap-1">
					<p
						className={cn('text-sm font-medium', isNeeded ? 'text-error-ink' : 'text-base-content')}
					>
						{syncLabel(view)}
					</p>
					{view.detail !== remote ? (
						<p className="text-muted text-sm select-text">{view.detail}</p>
					) : null}
				</div>
			) : null}
			<div className="flex justify-between gap-2">
				<Button variant="ghost" size="base" onClick={stop}>
					Stop backing up
				</Button>
				{/* What the person has to do, such as Choose for a conflict, else syncing again */}
				{view?.need != null &&
				view.need !== 'signIn' &&
				view.need !== 'failed' &&
				view.action != null ? (
					<Button variant="solid" size="base" onClick={() => actOnSyncNeed(workspace, shell, view)}>
						{view.action}
					</Button>
				) : (
					<Button
						variant="solid"
						size="base"
						disabled={view?.tone === 'syncing'}
						onClick={() => void workspace.sync.sync()}
					>
						{isNeeded ? 'Try again' : 'Sync now'}
					</Button>
				)}
			</div>
		</div>
	);
};
