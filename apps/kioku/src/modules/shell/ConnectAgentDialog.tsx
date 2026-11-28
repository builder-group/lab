import { useFeatureState } from 'feature-react/state';
import { Check, Copy } from 'lucide-react';
import React from 'react';
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Spinner
} from '@/components';
import { host, type TAgentSetup } from '@/environment';
import { useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';

/** Adds Kioku to Claude Code, or gives the setup for other apps such as the Claude desktop app */
export const ConnectAgentDialog: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.$isConnectOpen);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => shell.$isConnectOpen.set(open)}>
			<DialogContent aria-label="Connect an agent">
				<ConnectBody />
			</DialogContent>
		</Dialog>
	);
};

type TState =
	| { kind: 'idle' }
	| { kind: 'connecting' }
	| { kind: 'connected' }
	| { kind: 'failed'; message: string };

const ConnectBody: React.FC = () => {
	const workspace = useWorkspace();
	const [state, setState] = React.useState<TState>({ kind: 'idle' });
	const [setup, setSetup] = React.useState<TAgentSetup | null>(null);
	const [hasCopied, setHasCopied] = React.useState(false);

	React.useEffect(() => {
		void host.agentSetup(workspace.root).then(setSetup);
	}, [workspace]);

	const connect = async (): Promise<void> => {
		setState({ kind: 'connecting' });
		try {
			const result = await host.connectAgent(workspace.root);
			if (result.kind === 'connected') {
				setState({ kind: 'connected' });
			} else {
				setSetup(result.setup);
				setState({
					kind: 'failed',
					message: `Claude Code wasn't found. Install it, or run this in a terminal: ${result.setup.command}`
				});
			}
		} catch (error) {
			setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
		}
	};

	const copy = async (): Promise<void> => {
		if (setup == null) {
			return;
		}
		await navigator.clipboard.writeText(setup.json);
		setHasCopied(true);
	};

	return (
		<>
			<DialogHeader>
				<DialogTitle>Connect an agent</DialogTitle>
			</DialogHeader>
			<DialogBody className="flex flex-col gap-2 text-sm">
				<p className="text-muted-foreground-1">
					Agents read your pages and suggest changes. Each one waits under Changes until you keep or
					undo it.
				</p>
				{state.kind === 'connected' ? (
					<p className="text-foreground flex items-center gap-1.5">
						<Check className="text-success size-4" />
						Connected. Start a new Claude Code session to use Kioku.
					</p>
				) : null}
				{state.kind === 'failed' ? (
					<p className="text-attention break-words">{state.message}</p>
				) : null}
			</DialogBody>
			<DialogFooter>
				<Button disabled={setup == null} onClick={() => void copy()}>
					{hasCopied ? <Check /> : <Copy />}
					{hasCopied ? 'Copied' : 'Copy setup for other apps'}
				</Button>
				<Button
					variant="primary"
					disabled={state.kind === 'connecting'}
					onClick={() => void connect()}
				>
					{state.kind === 'connecting' ? <Spinner /> : null}
					Connect Claude Code
				</Button>
			</DialogFooter>
		</>
	);
};
