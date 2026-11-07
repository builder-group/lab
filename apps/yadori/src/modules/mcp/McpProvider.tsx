import React from 'react';
import { AgentPill } from './AgentPill';
import type { McpCx } from './McpCx';

const McpCxContext = React.createContext<McpCx | null>(null);

export const McpProvider: React.FC<TMcpProviderProps> = (props) => {
	const { cx, children } = props;

	React.useEffect(() => cx.mount(), [cx]);

	return (
		<McpCxContext value={cx}>
			{children}
			<AgentPill cx={cx} />
		</McpCxContext>
	);
};

interface TMcpProviderProps {
	cx: McpCx;
	children: React.ReactNode;
}

export function useMcpCx(): McpCx {
	const cx = React.use(McpCxContext);
	if (cx == null) {
		throw new Error('useMcpCx needs an McpProvider');
	}
	return cx;
}
