import { useFeatureState } from 'feature-react/state';
import { Cloud, CloudOff, LoaderCircle, TriangleAlert } from 'lucide-react';
import React from 'react';
import { Button } from '@/components';
import { cn, relativeTime } from '@/lib';
import { useWorkspace } from '../workspace';

/** Backup state of the workspace: where it syncs, whether it's up to date, and a way to connect */
export const SyncButton: React.FC = () => {
	const workspace = useWorkspace();
	const { versions } = workspace;
	const sync = useFeatureState(versions.$sync);
	const state = useFeatureState(versions.$syncState);
	const [isConnecting, setIsConnecting] = React.useState(false);
	const [now, setNow] = React.useState(() => Date.now());

	// Keeps "synced 3 min ago" fresh
	React.useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 30_000);
		return () => window.clearInterval(timer);
	}, []);

	if (sync.remote == null) {
		return (
			<>
				<button
					type="button"
					onClick={() => setIsConnecting(true)}
					className="text-fg-2 hover:bg-hover flex h-8 items-center gap-2 rounded-md px-2 text-sm"
				>
					<CloudOff className="text-fg-3 size-4" />
					<span className="flex-1 text-left">Only on this Mac</span>
					<span className="text-primary text-xs">Back up</span>
				</button>
				{isConnecting ? <ConnectDialog onClose={() => setIsConnecting(false)} /> : null}
			</>
		);
	}

	const waiting =
		sync.ahead > 0 ? `${sync.ahead} ${sync.ahead === 1 ? 'version' : 'versions'} to upload` : null;
	const view = (() => {
		switch (state.kind) {
			case 'syncing':
				return { icon: LoaderCircle, label: 'Syncing…', spin: true };
			case 'offline':
				return {
					icon: CloudOff,
					label: waiting != null ? `Offline · ${waiting}` : 'Offline',
					detail: 'Versions stay on this Mac until you are online'
				};
			case 'conflict':
				return {
					icon: TriangleAlert,
					label: 'Changed on another device',
					detail: state.message,
					tone: 'attention'
				};
			case 'failed':
				return {
					icon: TriangleAlert,
					label: "Couldn't sync",
					detail: state.message,
					tone: 'attention'
				};
			case 'synced':
				return {
					icon: Cloud,
					label: waiting ?? `Synced ${relativeTime(state.at, Math.max(now, state.at))}`
				};
			case 'idle':
				return { icon: Cloud, label: waiting ?? 'Sync now' };
		}
	})();
	const Icon = view.icon;
	return (
		<button
			type="button"
			title={[view.detail, sync.remote].filter(Boolean).join('\n')}
			onClick={() => void versions.sync()}
			className="text-fg-2 hover:bg-hover flex h-8 items-center gap-2 rounded-md px-2 text-sm"
		>
			<Icon
				className={cn(
					'text-fg-3 size-4',
					view.spin === true && 'animate-spin',
					view.tone === 'attention' && 'text-attention'
				)}
			/>
			<span className="flex-1 truncate text-left">{view.label}</span>
		</button>
	);
};

const ConnectDialog: React.FC<{ onClose: () => void }> = (props) => {
	const { onClose } = props;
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
			const result = workspace.versions.$syncState.get();
			if (result.kind === 'synced') {
				onClose();
			}
		} catch (e) {
			setError(String(e));
		} finally {
			setIsBusy(false);
		}
	};

	const failure =
		state.kind === 'failed' || state.kind === 'offline' || state.kind === 'conflict'
			? state.message
			: error;
	return (
		<div
			className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[18vh]"
			onClick={onClose}
		>
			<div
				className="bg-popover shadow-pop w-[440px] rounded-xl p-5"
				onClick={(e) => e.stopPropagation()}
			>
				<h2 className="text-fg text-base font-semibold">Back up and sync</h2>
				<p className="text-fg-2 mt-1.5 text-sm leading-relaxed">
					Kioku keeps a copy of every version in a git repository you choose, such as a private
					repository on GitHub. Your pages stay usable offline and sync when you are back online.
				</p>
				<ol className="text-fg-2 mt-3 list-decimal space-y-1 pl-5 text-sm">
					<li>Create an empty private repository, for example on github.com/new</li>
					<li>Paste its address below</li>
				</ol>
				<input
					autoFocus
					value={url}
					onChange={(e) => setUrl(e.target.value)}
					onKeyDown={(e) => e.key === 'Enter' && void connect()}
					placeholder="git@github.com:you/notes.git"
					className="bg-card text-fg shadow-panel placeholder:text-fg-3 focus:ring-primary/30 mt-4 h-9 w-full rounded-md px-3 font-mono text-xs outline-none focus:ring-2"
				/>
				{failure != null && !isBusy ? (
					<p className="bg-danger/10 text-danger mt-2 rounded-md px-3 py-2 text-xs">{failure}</p>
				) : null}
				<div className="mt-4 flex justify-end gap-2">
					<Button onClick={onClose}>Cancel</Button>
					<Button
						variant="primary"
						disabled={url.trim() === '' || isBusy}
						onClick={() => void connect()}
					>
						{isBusy ? 'Connecting…' : 'Connect'}
					</Button>
				</div>
			</div>
		</div>
	);
};
