import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	CheckIcon,
	copyText,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Spinner,
	Switch
} from '@/components';
import { commands, type AgentSetup } from '@/environment';
import { errorMessage } from '@/lib';
import { useWorkspace } from '../../workspace';
import type { ShellCx } from '../ShellCx';

/**
 * Adds Kioku to Claude Code, or gives the setup for other apps such as the Claude desktop app. It reads as a Mac's
 * sheet: no close button in its corner, its buttons push buttons in one row, the one that only copies at the start,
 * Cancel, or Done once connected, and Connect Claude Code, the default, at the end.
 */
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
	// Agents get only the tools that read, through `kioku mcp --read-only`
	const [isReadOnly, setIsReadOnly] = React.useState(false);

	React.useEffect(() => {
		void commands.agentSetup(workspace.root, isReadOnly).then(setSetup);
	}, [workspace, isReadOnly]);

	const changeReadOnly = (readOnly: boolean): void => {
		setIsReadOnly(readOnly);
		// What was connected or copied was the other mode
		setState({ kind: 'idle' });
		setHasCopied(false);
	};

	const connect = async (): Promise<void> => {
		setState({ kind: 'connecting' });
		try {
			const result = await commands.connectAgent(workspace.root, isReadOnly);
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
		setHasCopied(await copyText(setup.json));
	};

	return (
		<>
			<DialogHeader hasClose={false}>
				<DialogTitle>Connect an agent</DialogTitle>
				<DialogDescription>
					Agents read and edit your pages. Their edits show under Changes with their name until they
					are in a version.
				</DialogDescription>
			</DialogHeader>
			<DialogBody className="text-sm">
				<label className="flex items-center gap-2">
					<span className="flex flex-1 flex-col">
						<span className="text-base-content">Read only</span>
						<span className="text-subtle">Agents can read your pages but not change them.</span>
					</span>
					<Switch
						checked={isReadOnly}
						isDisabled={state.kind === 'connecting'}
						onCheckedChange={changeReadOnly}
					/>
				</label>
				{state.kind === 'connected' ? (
					<p className="text-base-content flex items-center gap-1.5">
						<CheckIcon className="text-success-ink size-(--icon-base)" />
						Connected. Start a new Claude Code session to use Kioku.
					</p>
				) : state.kind === 'failed' ? (
					<p className="text-error-ink break-words">{state.message}</p>
				) : null}
			</DialogBody>
			<DialogFooter>
				<Button
					variant="default"
					isDisabled={setup == null}
					onClick={() => void copy()}
					className="mr-auto"
				>
					{hasCopied ? 'Copied' : 'Copy setup for other apps'}
				</Button>
				<Button variant="default" onClick={() => shell.$isConnectOpen.set(false)}>
					{state.kind === 'connected' ? 'Done' : 'Cancel'}
				</Button>
				<Button
					variant="default"
					intent="primary"
					isDisabled={state.kind === 'connecting'}
					onClick={() => void connect()}
				>
					{state.kind === 'connecting' ? <Spinner /> : null}
					Connect Claude Code
				</Button>
			</DialogFooter>
		</>
	);
};
