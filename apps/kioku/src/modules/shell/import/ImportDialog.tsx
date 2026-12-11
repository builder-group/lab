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
	Input,
	SegmentedControl,
	Spinner
} from '@/components';
import { commands, openLink } from '@/environment';
import { cn, count, counted } from '@/lib';
import { useWorkspace } from '../../workspace';
import type { ShellCx } from '../ShellCx';
import { importedCounts, importFromNotion } from './import-notion';
import type { NotionApiImportCx, TNotionApiState } from './NotionApiImportCx';

const INTEGRATIONS_URL = 'https://www.notion.so/profile/integrations';

/**
 * Import from Notion: an export's zip, or Notion's API with an integration's secret. Into a workspace with pages of its
 * own it says first that Notion's pages go beside them, and offers a new workspace instead. A sheet as macOS draws one:
 * no × in its header, Cancel beside its default button, Escape as Cancel.
 */
export const ImportDialog: React.FC<TImportDialogProps> = (props) => {
	const { shell, onImportNew } = props;
	const isOpen = useFeatureState(shell.$isImportOpen);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => shell.$isImportOpen.set(open)}>
			<DialogContent aria-label="Import from Notion">
				<ImportBody shell={shell} onImportNew={onImportNew} />
			</DialogContent>
		</Dialog>
	);
};

interface TImportDialogProps {
	shell: ShellCx;
	/** Chooses a folder for a new workspace and opens this dialog there */
	onImportNew: () => void;
}

type TSource = 'api' | 'export';

const SOURCES = [
	{ value: 'api', label: 'From Notion (API)' },
	{ value: 'export', label: 'From an export' }
] as const;

const ImportBody: React.FC<TImportDialogProps> = (props) => {
	const { shell, onImportNew } = props;
	const workspace = useWorkspace();
	const cx = shell.notionApi;
	const state = useFeatureState(cx.$state);
	const [source, setSource] = React.useState<TSource>('api');
	const [secret, setSecret] = React.useState('');
	const [isReplacing, setIsReplacing] = React.useState(false);
	const needsSecret =
		(state.kind === 'ready' || state.kind === 'failed') && (!state.hasSecret || isReplacing);
	const start = (): void => {
		if (!needsSecret) {
			void cx.import();
		} else if (secret.trim() !== '') {
			setIsReplacing(false);
			void cx.importWith(secret);
		}
	};

	// Pages of the workspace's own, beside the example's, which the import's pages would go beside
	const [ownPages, setOwnPages] = React.useState(0);

	React.useEffect(() => {
		void cx.refresh();
	}, [cx]);

	React.useEffect(() => {
		let isCurrent = true;
		void commands
			.ownPageCount(workspace.root)
			.then((count) => isCurrent && setOwnPages(count))
			.catch(() => {});
		return () => {
			isCurrent = false;
		};
	}, [workspace]);

	const fromExport = (): void => {
		shell.$isImportOpen.set(false);
		void importFromNotion(workspace);
	};

	const isBusy = state.kind === 'running' || state.kind === 'loading';
	const isExport = source === 'export' && !isBusy;
	// Not for resuming an import that already went here
	const isResuming = (state.kind === 'ready' || state.kind === 'failed') && state.stoppedAt != null;
	const isStart = source === 'export' ? !isBusy : state.kind === 'ready' || state.kind === 'failed';
	const hasPages = ownPages > 0 && isStart && !isResuming;
	const importNew = (): void => {
		shell.$isImportOpen.set(false);
		onImportNew();
	};
	return (
		<>
			<DialogHeader hasClose={false}>
				<DialogTitle>Import from Notion</DialogTitle>
			</DialogHeader>
			<DialogBody>
				{!isBusy && state.kind !== 'done' ? (
					<SegmentedControl value={source} onValueChange={setSource} options={SOURCES} />
				) : null}
				{hasPages ? <HasPagesNote count={ownPages} /> : null}
				{/* Both panes in one place, the other one hidden, so the sheet keeps the taller one's height and its
				switch stays put across them, as a native sheet keeps one size across its tabs */}
				<div className="grid *:col-start-1 *:row-start-1">
					{!isBusy ? (
						<p className={cn('text-subtle text-sm', !isExport && 'invisible')} inert={!isExport}>
							Notion's Markdown & CSV export, with subpages.
						</p>
					) : null}
					<div className={cn('flex flex-col gap-3', isExport && 'invisible')} inert={isExport}>
						<ApiBody
							state={state}
							secret={needsSecret ? secret : null}
							onSecret={setSecret}
							onReplace={() => setIsReplacing(true)}
							onStart={start}
						/>
					</div>
				</div>
			</DialogBody>
			{isExport ? (
				<DialogFooter>
					{hasPages ? <NewWorkspaceButton onClick={importNew} /> : null}
					<CancelButton onClick={() => shell.$isImportOpen.set(false)} />
					<Button variant="default" intent="primary" onClick={fromExport}>
						Choose the export…
					</Button>
				</DialogFooter>
			) : (
				<ApiFooter
					state={state}
					cx={cx}
					onStart={start}
					onClose={() => shell.$isImportOpen.set(false)}
					onImportNew={hasPages ? importNew : null}
				/>
			)}
		</>
	);
};

/** Says the workspace has pages of its own, which Notion's pages go in beside */
const HasPagesNote: React.FC<{ count: number }> = (props) => {
	const { count } = props;
	const pages = counted(count, 'page', 'pages');
	return (
		<p role="note" className="bg-fill-subtle text-muted rounded px-2.5 py-2 text-xs">
			This workspace already has {pages}, and Notion's pages go in beside them. To keep them apart,
			import into a new workspace.
		</p>
	);
};

/** The other way to go, at the sheet's leading edge, a push button as macOS's sheets have it */
const NewWorkspaceButton: React.FC<{ onClick: () => void }> = (props) => {
	const { onClick } = props;
	return (
		<Button variant="default" className="mr-auto" onClick={onClick}>
			New workspace…
		</Button>
	);
};

const CancelButton: React.FC<{ onClick: () => void }> = (props) => {
	const { onClick } = props;
	return (
		<Button variant="default" onClick={onClick}>
			Cancel
		</Button>
	);
};

const ApiBody: React.FC<TApiBodyProps> = (props) => {
	const { state, secret, onSecret, onReplace, onStart } = props;
	switch (state.kind) {
		case 'loading':
			return <Spinner />;
		case 'running': {
			const progress =
				state.total > 0
					? ` · ${count(state.done)} of ${counted(state.total, 'page', 'pages')}`
					: '';
			// Requests keep counting while one long step runs, such as a database of thousands of rows
			const requests =
				state.requests > 0 ? ` · ${counted(state.requests, 'request', 'requests')}` : '';
			const share = state.total > 0 ? Math.min(1, state.done / state.total) : 0;
			return (
				<div className="flex flex-col gap-2" role="status" aria-label="Import progress">
					<p className="text-base-content text-sm tabular-nums">
						{state.isStopping ? 'Stopping…' : `${state.phase}${progress}${requests}`}
					</p>
					<div className="bg-fill-selected h-1 overflow-hidden rounded-full">
						<div
							className="bg-primary duration-base h-full transition-[width]"
							style={{ width: `${Math.round(share * 100)}%` }}
						/>
					</div>
				</div>
			);
		}
		case 'done': {
			return (
				<p className="text-base-content text-sm" role="status">
					Imported {importedCounts(state.summary)}.
				</p>
			);
		}
		case 'ready':
		case 'failed': {
			return (
				<>
					{secret != null ? (
						<div className="flex flex-col gap-1.5">
							<label className="flex flex-col gap-1.5">
								<span className="text-base-content text-sm">Integration secret</span>
								<Input
									autoFocus
									type="password"
									autoComplete="off"
									value={secret}
									onChange={(e) => onSecret(e.target.value)}
									onKeyDown={(e) => e.key === 'Enter' && onStart()}
									placeholder="ntn_…"
									font="mono"
								/>
							</label>
							<Button
								variant="link"
								className="self-start px-0"
								onClick={() => openLink('url', INTEGRATIONS_URL)}
							>
								Create an integration and share your pages with it
							</Button>
						</div>
					) : (
						<p className="text-subtle text-sm">
							{state.stoppedAt != null
								? `Stopped after ${state.stoppedAt} pages.`
								: 'Imports every page shared with your integration.'}{' '}
							<Button variant="link" className="h-auto px-0" onClick={onReplace}>
								Use another secret
							</Button>
						</p>
					)}
					{state.kind === 'failed' ? (
						<p className="bg-error/20 text-error-ink rounded px-2.5 py-2 text-xs break-words">
							{state.message}
						</p>
					) : null}
				</>
			);
		}
	}
};

interface TApiBodyProps {
	state: TNotionApiState;
	/** The secret being typed, `null` while one is kept */
	secret: string | null;
	onSecret: (secret: string) => void;
	onReplace: () => void;
	onStart: () => void;
}

const ApiFooter: React.FC<TApiFooterProps> = (props) => {
	const { state, cx, onStart, onClose, onImportNew } = props;
	switch (state.kind) {
		case 'loading':
			return (
				<DialogFooter>
					<CancelButton onClick={onClose} />
				</DialogFooter>
			);
		case 'running':
			return (
				<DialogFooter>
					<Button variant="ghost" isDisabled={state.isStopping} onClick={() => void cx.stop()}>
						Stop
					</Button>
					<Button variant="default" onClick={onClose}>
						Continue in background
					</Button>
				</DialogFooter>
			);
		case 'done':
			return (
				<DialogFooter>
					<Button variant="default" intent="primary" onClick={onClose}>
						Done
					</Button>
				</DialogFooter>
			);
		case 'ready':
		case 'failed': {
			return (
				<DialogFooter>
					{onImportNew != null ? <NewWorkspaceButton onClick={onImportNew} /> : null}
					{state.stoppedAt != null ? (
						<Button variant="default" onClick={() => void cx.startOver()}>
							Start over
						</Button>
					) : null}
					<CancelButton onClick={onClose} />
					<Button variant="default" intent="primary" onClick={onStart}>
						{state.stoppedAt != null ? 'Resume' : 'Import'}
					</Button>
				</DialogFooter>
			);
		}
	}
};

interface TApiFooterProps {
	state: TNotionApiState;
	cx: NotionApiImportCx;
	onStart: () => void;
	onClose: () => void;
	/** Offered while the workspace has pages of its own, `null` otherwise */
	onImportNew: (() => void) | null;
}
