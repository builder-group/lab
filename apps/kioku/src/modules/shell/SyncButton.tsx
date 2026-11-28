import { useFeatureState } from 'feature-react/state';
import { Cloud, CloudOff, TriangleAlert } from 'lucide-react';
import React from 'react';
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input,
	SidebarRow,
	Spinner,
	Tooltip
} from '@/components';
import { cn, relativeTime } from '@/lib';
import { useWorkspace } from '../workspace';

/** Backup state of the workspace: whether it's up to date, and a way to connect */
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
				<SidebarRow onClick={() => setIsConnecting(true)}>
					<CloudOff />
					<span className="flex-1 truncate">Only on this Mac</span>
					<span className="text-primary-ink text-xs">Back up</span>
				</SidebarRow>
				<ConnectDialog isOpen={isConnecting} onClose={() => setIsConnecting(false)} />
			</>
		);
	}

	const waiting =
		sync.ahead > 0 ? `${sync.ahead} ${sync.ahead === 1 ? 'version' : 'versions'} to upload` : null;
	const view = ((): TSyncView => {
		switch (state.kind) {
			case 'syncing':
				return { label: 'Syncing…' };
			case 'offline':
				return { icon: CloudOff, label: waiting != null ? `Offline · ${waiting}` : 'Offline' };
			case 'conflict':
				return {
					icon: TriangleAlert,
					label: 'Changed on another device',
					detail: state.message,
					isAttention: true
				};
			case 'failed':
				return {
					icon: TriangleAlert,
					label: "Couldn't sync",
					detail: state.message,
					isAttention: true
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
		<Tooltip content={view.detail ?? sync.remote} side="top" className="max-w-80">
			<SidebarRow onClick={() => void versions.sync()}>
				{Icon == null ? (
					<Spinner />
				) : (
					<Icon className={cn(view.isAttention === true && 'text-attention')} />
				)}
				<span className="flex-1 truncate">{view.label}</span>
			</SidebarRow>
		</Tooltip>
	);
};

interface TSyncView {
	/** Absent while syncing, when a spinner shows */
	icon?: React.FC<{ className?: string }>;
	label: string;
	detail?: string;
	isAttention?: boolean;
}

const ConnectDialog: React.FC<{ isOpen: boolean; onClose: () => void }> = (props) => {
	const { isOpen, onClose } = props;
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
