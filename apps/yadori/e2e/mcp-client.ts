import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const YADORI_BIN = join(APP_ROOT, 'target/debug/yadori');

export interface TToolResult {
	content: { type: string; text?: string; data?: string; mimeType?: string }[];
	isError: boolean;
}

/** A scripted MCP client: the real `yadori mcp` process, spoken to the way an agent speaks to it */
export class McpClient {
	private readonly process: ChildProcessWithoutNullStreams;
	private nextId = 1;
	private readonly pending = new Map<number, (message: Record<string, unknown>) => void>();
	readonly stderr: string[] = [];

	constructor(binary: string, env: Record<string, string>) {
		this.process = spawn(binary, ['mcp'], { env: { ...process.env, ...env } });
		createInterface({ input: this.process.stdout }).on('line', (line) => {
			const message = JSON.parse(line) as Record<string, unknown>;
			const id = message['id'] as number;
			this.pending.get(id)?.(message);
			this.pending.delete(id);
		});
		this.process.stderr.on('data', (chunk: Buffer) => this.stderr.push(chunk.toString()));
	}

	request(method: string, params: unknown = {}): Promise<Record<string, unknown>> {
		const id = this.nextId++;
		return new Promise((resolve) => {
			this.pending.set(id, resolve);
			this.process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
		});
	}

	notify(method: string): void {
		this.process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
	}

	async initialize(client = 'scripted-client'): Promise<Record<string, unknown>> {
		const reply = await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: client, version: '1' } });
		this.notify('notifications/initialized');
		return reply['result'] as Record<string, unknown>;
	}

	async tool(name: string, args: unknown = {}): Promise<TToolResult> {
		const reply = await this.request('tools/call', { name, arguments: args });
		if (reply['error'] != null) {
			throw new Error(`${name}: ${JSON.stringify(reply['error'])}`);
		}
		return reply['result'] as TToolResult;
	}

	/** A tool that answers JSON, parsed. Throws on an error reply, so a test reads straight. */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Replies are JSON, and these tests read into them freely
	async json(name: string, args: unknown = {}): Promise<any> {
		const result = await this.tool(name, args);
		if (result.isError) {
			throw new Error(`${name} failed: ${result.content[0]?.text ?? ''}`);
		}
		return JSON.parse(result.content.find((block) => block.type === 'text')?.text ?? 'null');
	}

	close(): void {
		this.process.stdin.end();
		this.process.kill();
	}
}

/** A socket path has to be short, and the system's temporary folder may not be */
export function shortTemporaryFolder(): string {
	return mkdtempSync('/tmp/ymcp-');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- A fixture read from JSON
export function realPart(): { part: Record<string, any>; svg: string; portKinds: unknown } {
	const folder = join(APP_ROOT, 'e2e/fixtures/parts');
	return {
		part: JSON.parse(readFileSync(join(folder, 'victron-smartshunt-500a.json'), 'utf8')) as Record<string, unknown>,
		svg: readFileSync(join(folder, 'victron-smartshunt-500a.svg'), 'utf8'),
		portKinds: JSON.parse(readFileSync(join(folder, 'port-kinds.json'), 'utf8'))
	};
}

/** A PNG's first bytes, so a test knows an image block really holds an image */
export function isPng(base64: string | undefined): boolean {
	return base64 != null && Buffer.from(base64, 'base64').subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n';
}
