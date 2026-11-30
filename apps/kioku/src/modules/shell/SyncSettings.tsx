import { useFeatureState } from 'feature-react/state';
import { Cloud } from 'lucide-react';
import React from 'react';
import { Button, Input, tellError } from '@/components';
import { cn, errorMessage } from '@/lib';
import { useWorkspace } from '../workspace';
import { useSyncView } from './use-sync-view';

/**
 * Backing up, for the Back up dialog and the Sync section of Settings: a repository's address to connect while there
 * is none, else where the workspace backs up to, how syncing stands with what to do, Sync now and Stop backing up.
 * Signing in is the Mac's own git setup, so nothing here asks for a password.
 */
export const SyncSettings: React.FC<TSyncSettingsProps> = (props) => {
	const { onConnected } = props;
	const workspace = useWorkspace();
	const status = useFeatureState(workspace.versions.$sync);
	if (status.remote == null) {
		return <ConnectForm onConnected={onConnected} />;
	}
	return <Connected remote={status.remote} />;
};

interface TSyncSettingsProps {
	/** After connecting, such as to close the dialog it is in */
	onConnected?: () => void;
}

const ConnectForm: React.FC<TSyncSettingsProps> = (props) => {
	const { onConnected } = props;
	const workspace = useWorkspace();
	const [url, setUrl] = React.useState('');
	const [isBusy, setIsBusy] = React.useState(false);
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
			// Connected, though a first sync that needs the person shows here, with what to do
			if (workspace.sync.$state.get().kind === 'synced') {
				onConnected?.();
			}
		} catch (e) {
			setError(errorMessage(e));
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<div className="flex flex-col gap-3">
			<p className="text-muted-foreground-1 text-sm">
				Back up this workspace to a private repository, such as a new, empty one on GitHub. Your
				other devices sync through it.
			</p>
			<Input
				autoFocus
				size="base"
				value={url}
				onChange={(e) => setUrl(e.target.value)}
				onKeyDown={(e) => e.key === 'Enter' && void connect()}
				placeholder="https://github.com/you/notes.git"
				aria-label="Repository address"
				aria-describedby={hintId}
				aria-invalid={error != null ? true : undefined}
				font="mono"
			/>
			<p id={hintId} className="text-muted-foreground-2 text-xs">
				Kioku signs in the way git does on this Mac: the Keychain, an SSH key or GitHub&apos;s gh.
				It keeps no passwords.
			</p>
			{error != null && !isBusy ? (
				<p
					role="alert"
					className="bg-destructive-soft text-destructive rounded-md px-2.5 py-2 text-xs select-text"
				>
					{error}
				</p>
			) : null}
			<div className="flex justify-end">
				<Button
					variant="solid"
					intent="accent"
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
			<div className="bg-secondary flex items-center gap-2 rounded-md px-2.5 py-2">
				<Cloud className="text-muted-foreground-2 size-(--icon-sm) shrink-0" />
				<span className="text-foreground min-w-0 flex-1 truncate font-mono text-xs" title={remote}>
					{remote}
				</span>
			</div>
			{view != null ? (
				<div className="flex flex-col gap-1">
					<p
						className={cn('text-sm font-medium', isNeeded ? 'text-destructive' : 'text-foreground')}
					>
						{view.label}
					</p>
					{view.detail !== remote ? (
						<p className="text-muted-foreground-1 text-sm select-text">{view.detail}</p>
					) : null}
				</div>
			) : null}
			<div className="flex justify-between gap-2">
				<Button variant="ghost" size="base" onClick={stop}>
					Stop backing up
				</Button>
				<Button
					variant="solid"
					size="base"
					disabled={view?.tone === 'syncing'}
					onClick={() => void workspace.sync.sync()}
				>
					{isNeeded ? 'Try again' : 'Sync now'}
				</Button>
			</div>
		</div>
	);
};
