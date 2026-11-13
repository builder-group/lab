import { afterEach, describe, expect, it, vi } from 'vitest';
import { specta } from '@/environment';
import { StudioCx } from '@/modules/studio';
import { TOOL_TIMEOUT_MS } from './McpCx';

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const request = (requestId: number, tool: string): specta.McpRequestEvent => ({ requestId, tool, argumentsJson: '{}' });

describe('MCP queue', () => {
	it('should never run a call that waited past the host giving up on it, as the agent may have tried again', async () => {
		vi.useFakeTimers();
		const cx = new StudioCx();
		vi.spyOn(specta.commands, 'mcpRespond').mockResolvedValue({ status: 'ok', data: null });
		let finishLong: () => void = () => undefined;
		const answer = vi.spyOn(cx.mcp, 'answer').mockImplementation(async (call) => {
			if (call.tool === 'long') await new Promise<void>((resolve) => (finishLong = resolve));
			return { content: [], isError: false, packagePath: null };
		});
		const enqueue = (cx.mcp as unknown as { enqueue: (event: specta.McpRequestEvent) => void }).enqueue.bind(cx.mcp);
		enqueue(request(1, 'long'));
		enqueue(request(2, 'edit'));
		await vi.advanceTimersByTimeAsync(TOOL_TIMEOUT_MS + 1000);
		finishLong();
		await vi.advanceTimersByTimeAsync(10);
		expect(answer.mock.calls.map(([call]) => call.tool)).toEqual(['long']);
	});

	it('should answer build.stop at once, and only build.stop itself, not a call that merely mentions it', async () => {
		const cx = new StudioCx();
		vi.spyOn(specta.commands, 'mcpRespond').mockResolvedValue({ status: 'ok', data: null });
		let finishLong: () => void = () => undefined;
		const answer = vi.spyOn(cx.mcp, 'answer').mockImplementation(async (call) => {
			if (call.tool === 'long') await new Promise<void>((resolve) => (finishLong = resolve));
			return { content: [], isError: false, packagePath: null };
		});
		const enqueue = (cx.mcp as unknown as { enqueue: (event: specta.McpRequestEvent) => void }).enqueue.bind(cx.mcp);
		enqueue(request(1, 'long'));
		enqueue({ requestId: 2, tool: 'run_command', argumentsJson: JSON.stringify({ id: 'project.execute', args: { commands: [{ id: 'build.stop' }] } }) });
		enqueue({ requestId: 3, tool: 'run_command', argumentsJson: JSON.stringify({ id: 'build.stop' }) });
		await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
		// The long call and build.stop: the call that only names build.stop waits its turn
		expect(answer.mock.calls.map(([call]) => (JSON.parse(call.argumentsJson) as { id?: string }).id ?? call.tool).sort()).toEqual(['build.stop', 'long']);
		finishLong();
		await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(3));
	});
});
