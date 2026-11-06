import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { useShellCx } from '@/modules/shell';
import { CopyButton, PanelSection } from './kit';

const CONFIG = `{
  "mcpServers": {
    "yadori": {
      "command": "yadori",
      "args": ["mcp"]
    }
  }
}`;

/** Whether an agent is connected, and how to connect one. There is no chat in the app: agents come from outside. */
export const AgentPanel: React.FC = () => {
	const shell = useShellCx();
	const isConnected = useFeatureState(shell.$isAgentConnected);

	return (
		<div
			className="pb-6"
			data-testid="agent-panel"
		>
			<div className="px-4 pt-3 pr-10 pb-3">
				<h2 className="text-title text-ink font-semibold tracking-[var(--tracking-title)]">Agent</h2>
				<div
					className="text-ui text-ink-2 mt-1 flex items-center gap-1.5"
					data-testid="agent-status"
				>
					<span className={cn('inline-block size-[7px] shrink-0 rounded-full', isConnected ? 'bg-ok' : 'border-ink-3 border')} />
					{isConnected ? 'Connected. Its edits show live and undo in one step.' : 'Not connected'}
				</div>
			</div>
			{!isConnected ? (
				<PanelSection title="Connect one">
					<p className="text-ui text-ink-2 mb-2">Add Yadori to your agent's MCP settings, with this project open here.</p>
					<pre className="bg-control border-line mono-tabular text-micro text-ink mb-2 overflow-x-auto rounded-md border p-2 whitespace-pre">{CONFIG}</pre>
					<CopyButton text={CONFIG} />
				</PanelSection>
			) : null}
		</div>
	);
};
