import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

// Built by playwright.config.ts before the tests run
const KIOKU = path.join(import.meta.dirname, '..', '..', '..', 'target', 'debug', 'kioku');
// This run's folder for Kioku's records on this Mac, shared with the bridge, see playwright.config.ts
// eslint-disable-next-line turbo/no-undeclared-env-vars
const STATE_DIR = process.env['KIOKU_E2E_STATE_DIR'];

/**
 * Calls one MCP tool through `kioku mcp` on `root`, as the agent Claude Code's client names, in `session`. Resolves to
 * the tool's text, and rejects with it when the tool fails.
 */
export async function callTool(
	root: string,
	agent: { name: string; session: string },
	tool: string,
	args: Record<string, unknown>
): Promise<string> {
	if (STATE_DIR == null) {
		throw new Error('KIOKU_E2E_STATE_DIR is unset: run the tests through playwright.config.ts');
	}
	const child = spawn(KIOKU, ['mcp'], {
		env: {
			...process.env,
			KIOKU_WORKSPACE: root,
			KIOKU_STATE_DIR: STATE_DIR,
			CLAUDE_CODE_SESSION_ID: agent.session
		},
		stdio: ['pipe', 'pipe', 'inherit']
	});
	const lines = readline.createInterface({ input: child.stdout });
	const waiting = new Map<number, (message: TRpcMessage) => void>();
	lines.on('line', (line) => {
		const message = JSON.parse(line) as TRpcMessage;
		if (message.id != null) {
			waiting.get(message.id)?.(message);
		}
	});
	// A server that fails to start or dies fails the call at once, rather than at the test's timeout
	const ended = new Promise<never>((_, reject) => {
		child.once('error', reject);
		child.once('exit', (code, signal) => {
			reject(new Error(`kioku mcp ended before answering ${tool} (${signal ?? `exit ${code}`})`));
		});
	});
	ended.catch(() => undefined);
	// Writing to a server that died is told by `ended`
	child.stdin.on('error', () => undefined);
	const request = (id: number, method: string, params: unknown): Promise<TRpcMessage> =>
		Promise.race([
			new Promise<TRpcMessage>((resolve) => {
				waiting.set(id, resolve);
				child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
			}),
			ended
		]);
	try {
		await request(1, 'initialize', {
			protocolVersion: '2025-06-18',
			capabilities: {},
			clientInfo: { name: 'claude-code', title: agent.name, version: '1.0.0' }
		});
		child.stdin.write(
			`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`
		);
		const answer = await request(2, 'tools/call', { name: tool, arguments: args });
		const text =
			answer.result?.content?.map((c) => c.text).join('\n') ?? answer.error?.message ?? '';
		if (answer.result?.isError === true || answer.error != null) {
			throw new Error(`${tool}: ${text}`);
		}
		return text;
	} finally {
		child.stdin.end();
		lines.close();
	}
}

interface TRpcMessage {
	id?: number;
	result?: { content?: { text: string }[]; isError?: boolean };
	error?: { message: string };
}
