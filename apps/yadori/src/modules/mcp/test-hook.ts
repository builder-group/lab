import type { TAgentToolReply } from '@/environment/host/types';
import type { McpCx } from './McpCx';

/** What the MCP end-to-end test's host drives the app through, as a browser has no socket. Only installed in development. */
export interface TYadoriMcpTestHook {
	answer: (tool: string, args: unknown, client: string | null) => Promise<TAgentToolReply>;
}

declare global {
	interface Window {
		__yadoriMcp: TYadoriMcpTestHook;
	}
}

export function installMcpTestHook(cx: McpCx): void {
	window.__yadoriMcp = {
		answer: (tool, args, client) => cx.answer(tool, args, client)
	};
}
