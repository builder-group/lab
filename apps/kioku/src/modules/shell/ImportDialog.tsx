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
import { openLink } from '@/environment';
import { useWorkspace } from '../workspace';
import { importFromNotion } from './import-notion';
import type { NotionApiImportCx, TNotionApiState } from './NotionApiImportCx';
import type { ShellCx } from './ShellCx';

const INTEGRATIONS_URL = 'https://www.notion.so/profile/integrations';

/** Import from Notion: an export's zip, or Notion's API with an integration's secret */
export const ImportDialog: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.$isImportOpen);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => shell.$isImportOpen.set(open)}>
			<DialogContent aria-label="Import from Notion">
				<ImportBody shell={shell} />
			</DialogContent>
		</Dialog>
	);
};

type TSource = 'api' | 'export';

const SOURCES = [
	{ value: 'api', label: 'From Notion (API)' },
	{ value: 'export', label: 'From an export' }
] as const;

const ImportBody: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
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

	React.useEffect(() => {
		void cx.refresh();
	}, [cx]);

	const fromExport = (): void => {
		shell.$isImportOpen.set(false);
		void importFromNotion(workspace);
	};

	const isBusy = state.kind === 'running' || state.kind === 'loading';
	return (
		<>
			<DialogHeader>
				<DialogTitle>Import from Notion</DialogTitle>
			</DialogHeader>
			<DialogBody>
				{!isBusy && state.kind !== 'done' ? (
					<SegmentedControl value={source} onValueChange={setSource} options={SOURCES} />
				) : null}
				{source === 'export' && !isBusy ? (
					<p className="text-muted-foreground-2 text-sm">
						Notion's Markdown & CSV export, with subpages.
					</p>
				) : (
					<ApiBody
						state={state}
						secret={needsSecret ? secret : null}
						onSecret={setSecret}
						onReplace={() => setIsReplacing(true)}
						onStart={start}
					/>
				)}
			</DialogBody>
			{source === 'export' && !isBusy ? (
				<DialogFooter>
					<Button variant="solid" intent="accent" size="base" onClick={fromExport}>
						Choose the export…
					</Button>
				</DialogFooter>
			) : (
				<ApiFooter
					state={state}
					cx={cx}
					onStart={start}
					onClose={() => shell.$isImportOpen.set(false)}
				/>
			)}
		</>
	);
};

const ApiBody: React.FC<TApiBodyProps> = (props) => {
	const { state, secret, onSecret, onReplace, onStart } = props;
	switch (state.kind) {
		case 'loading':
			return <Spinner />;
		case 'running': {
			const counted = state.total > 0 ? ` · ${state.done} of ${state.total} pages` : '';
			// Requests keep counting while one long step runs, such as a database of thousands of rows
			const requests =
				state.requests > 0 ? ` · ${state.requests.toLocaleString('en-GB')} requests` : '';
			const share = state.total > 0 ? Math.min(1, state.done / state.total) : 0;
			return (
				<div className="flex flex-col gap-2" role="status" aria-label="Import progress">
					<p className="text-foreground text-sm tabular-nums">
						{state.isStopping ? 'Stopping…' : `${state.phase}${counted}${requests}`}
					</p>
					<div className="bg-secondary h-1 overflow-hidden rounded-full">
						<div
							className="bg-primary duration-base h-full transition-[width]"
							style={{ width: `${Math.round(share * 100)}%` }}
						/>
					</div>
				</div>
			);
		}
		case 'done': {
			const { pages, databases, rows } = state.summary;
			return (
				<p className="text-foreground text-sm" role="status">
					Imported {pages} pages, {databases} databases and {rows} rows.
				</p>
			);
		}
		case 'ready':
		case 'failed': {
			return (
				<>
					{secret != null ? (
						<div className="flex flex-col gap-1.5">
							<Input
								autoFocus
								type="password"
								autoComplete="off"
								value={secret}
								onChange={(e) => onSecret(e.target.value)}
								onKeyDown={(e) => e.key === 'Enter' && onStart()}
								placeholder="ntn_…"
								aria-label="Integration secret"
								font="mono"
							/>
							<Button
								variant="link"
								size="xs"
								className="self-start px-0"
								onClick={() => openLink('url', INTEGRATIONS_URL)}
							>
								Create an integration and share your pages with it
							</Button>
						</div>
					) : (
						<p className="text-muted-foreground-2 text-sm">
							{state.stoppedAt != null
								? `Stopped after ${state.stoppedAt} pages.`
								: 'Imports every page shared with your integration.'}{' '}
							<Button variant="link" size="xs" className="h-auto px-0" onClick={onReplace}>
								Use another secret
							</Button>
						</p>
					)}
					{state.kind === 'failed' ? (
						<p className="bg-destructive-soft text-destructive rounded-md px-2.5 py-2 text-xs break-words">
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
	const { state, cx, onStart, onClose } = props;
	switch (state.kind) {
		case 'loading':
			return <DialogFooter />;
		case 'running':
			return (
				<DialogFooter>
					<Button
						variant="ghost"
						size="base"
						disabled={state.isStopping}
						onClick={() => void cx.stop()}
					>
						Stop
					</Button>
					<Button variant="solid" size="base" onClick={onClose}>
						Continue in background
					</Button>
				</DialogFooter>
			);
		case 'done':
			return (
				<DialogFooter>
					<Button variant="solid" intent="accent" size="base" onClick={onClose}>
						Done
					</Button>
				</DialogFooter>
			);
		case 'ready':
		case 'failed': {
			return (
				<DialogFooter>
					{state.stoppedAt != null ? (
						<Button variant="ghost" size="base" onClick={() => void cx.startOver()}>
							Start over
						</Button>
					) : null}
					<Button variant="solid" intent="accent" size="base" onClick={onStart}>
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
}
