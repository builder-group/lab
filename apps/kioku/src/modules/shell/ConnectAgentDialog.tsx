import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	CheckIcon,
	CopyIcon,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Spinner
} from '@/components';
import { commands, type AgentSetup } from '@/environment';
import { cn, errorMessage } from '@/lib';
import { useWorkspace } from '../workspace';
import type { ShellCx } from './ShellCx';

/** Adds Kioku to Claude Code, or gives the setup for other apps such as the Claude desktop app */
export const ConnectAgentDialog: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.$isConnectOpen);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => shell.$isConnectOpen.set(open)}>
			<DialogContent aria-label="Connect an agent">
				<ConnectBody shell={shell} />
			</DialogContent>
		</Dialog>
	);
};

type TState =
	| { kind: 'idle' }
	| { kind: 'connecting' }
	| { kind: 'connected' }
	| { kind: 'failed'; message: string };

const ConnectBody: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const [state, setState] = React.useState<TState>({ kind: 'idle' });
	const [setup, setSetup] = React.useState<AgentSetup | null>(null);
	const [hasCopied, setHasCopied] = React.useState(false);

	React.useEffect(() => {
		void commands.agentSetup(workspace.root).then(setSetup);
	}, [workspace]);

	const connect = async (): Promise<void> => {
		setState({ kind: 'connecting' });
		try {
			const result = await commands.connectAgent(workspace.root);
			if (result.kind === 'connected') {
				setState({ kind: 'connected' });
				shell.setup.noteConnected();
			} else {
				setSetup(result.setup);
				setState({
					kind: 'failed',
					message: `Claude Code wasn't found. Install it, or run this in a terminal: ${result.setup.command}`
				});
			}
		} catch (error) {
			setState({ kind: 'failed', message: errorMessage(error) });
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
				<DialogDescription>
					Agents read and edit your pages. Their edits show under Changes with their name until they
					are in a version.
				</DialogDescription>
			</DialogHeader>
			{state.kind === 'connected' || state.kind === 'failed' ? (
				<DialogBody className="text-sm">
					{state.kind === 'connected' ? (
						<p className="text-foreground flex items-center gap-1.5">
							<CheckIcon className="text-success size-(--icon-base)" />
							Connected. Start a new Claude Code session to use Kioku.
						</p>
					) : (
						<p className="text-attention break-words">{state.message}</p>
					)}
				</DialogBody>
			) : null}
			<DialogFooter className={cn(state.kind !== 'connected' && state.kind !== 'failed' && 'pt-5')}>
				<Button variant="ghost" disabled={setup == null} onClick={() => void copy()}>
					{hasCopied ? <CheckIcon /> : <CopyIcon />}
					{hasCopied ? 'Copied' : 'Copy setup for other apps'}
				</Button>
				<Button
					variant="solid"
					intent="accent"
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
