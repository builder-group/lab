import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ok } from 'tuple-result';
import type { TAgentBridge, TAgentToolCall, TAgentToolReply, THost } from '@/environment/host/types';
import { ProjectCx } from '@/modules/project/ProjectCx';
import { samplePack } from '@/test-packs';
import { clientName, McpCx } from './McpCx';
import type { TAgentRenderer } from './mcp-tools';

const BATTERY = 'core-sample/battery';

function createHost(): THost {
	return {
		kind: 'browser',
		openProject: async () => Ok(null),
		saveProject: async (path) => Ok(path ?? 'chosen.yadori'),
		loadPacks: async () => Ok([{ origin: 'bundled', location: 'test', pack: samplePack(), issues: [] }]),
		onMenuCommand: () => () => undefined
	};
}

const renderer: TAgentRenderer = {
	rasterize: async (_svg, width) => ({ data: 'cG5n', width, height: 10 }),
	canvasSvg: () => '<svg/>'
};

const addBattery = { name: 'catalog.add', input: { partId: BATTERY, id: 'battery', place: { id: 'a', x: 0, y: 0 } }, label: 'Add the battery' };

let project: ProjectCx;
let cx: McpCx;

beforeEach(() => {
	// The flash and the pointer watch need a window, which is the end-to-end test's to check
	vi.stubGlobal('requestAnimationFrame', () => 0);
	vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined });
	project = new ProjectCx(createHost());
	project.setPackLoads([{ origin: 'bundled', location: 'test', pack: samplePack(), issues: [] }]);
	cx = new McpCx(project, {}, renderer);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function textOf(reply: TAgentToolReply): string {
	const block = reply.content[0];
	return block?.type === 'text' ? block.text : '';
}

describe('McpCx class', () => {
	it('should show the edit with who did it, and take it back once', async () => {
		const stop = cx.mount();
		await cx.answer('run_command', addBattery, 'claude-code');
		expect(cx.$lastEdit.value?.client).toBe('Claude Code');
		expect(cx.$lastEdit.value?.label).toBe('Add the battery');

		cx.undoLastEdit();
		expect(project.$document.value.placements).toEqual({});
		expect(cx.$lastEdit.value).toBeNull();
		stop();
	});

	it('should stop offering Undo once the person has edited', async () => {
		const stop = cx.mount();
		await cx.answer('run_command', addBattery, 'codex');
		expect(cx.$lastEdit.value).not.toBeNull();

		project.run('note.add', { id: 'n', canvasId: 'canvas-1', x: 0, y: 0, text: 'mine' });
		expect(cx.$lastEdit.value).toBeNull();

		cx.undoLastEdit();
		expect(project.$document.value.notes['n']).toBeDefined();
		stop();
	});

	it('should not join a person mid-drag, and should say so after a short wait', async () => {
		vi.useFakeTimers();
		project.beginGesture();
		const answering = cx.answer('run_command', addBattery, 'claude-code');
		await vi.advanceTimersByTimeAsync(2100);
		const reply = await answering;
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('dragging');
		project.cancelGesture();
		expect(project.$document.value.placements).toEqual({});
	});

	it('should go ahead once the person lets go', async () => {
		vi.useFakeTimers();
		project.beginGesture();
		const answering = cx.answer('run_command', addBattery, 'claude-code');
		await vi.advanceTimersByTimeAsync(200);
		project.commitGesture();
		await vi.advanceTimersByTimeAsync(100);
		const reply = await answering;
		expect(reply.isError).toBe(false);
		expect(Object.keys(project.$document.value.placements)).toEqual(['a']);
	});

	it('should answer a failure and keep answering afterwards', async () => {
		const broken = new McpCx(project, {}, {
			...renderer,
			canvasSvg: () => {
				throw new Error('boom');
			}
		});
		await broken.answer('run_command', addBattery, null);
		const reply = await broken.answer('preview', {}, null);
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('boom');
		expect((await broken.answer('list_commands', {}, null)).isError).toBe(false);
	});

	it('should not run a call that was cancelled while it waited for its turn', async () => {
		const replies: number[] = [];
		const calls: ((call: TAgentToolCall) => void)[] = [];
		const bridge = {
			onToolCall: (listener: (call: TAgentToolCall) => void) => {
				calls.push(listener);
				return () => undefined;
			},
			onClients: () => () => undefined,
			onNotice: () => () => undefined,
			clients: async () => [],
			begin: async (requestId: number) => requestId !== 1,
			respond: async (requestId: number) => {
				replies.push(requestId);
			}
		} as unknown as TAgentBridge;
		const bridged = new McpCx(project, { agent: bridge }, renderer);
		const stop = bridged.mount();
		calls[0]?.({ requestId: 1, tool: 'run_command', arguments: addBattery, client: 'codex' });
		calls[0]?.({ requestId: 2, tool: 'run_command', arguments: { ...addBattery, input: { ...addBattery.input, id: 'second', place: { id: 'b', x: 0, y: 0 } } }, client: 'codex' });
		await vi.waitFor(() => {
			expect(replies).toEqual([2]);
		});
		expect(Object.keys(project.$document.value.placements)).toEqual(['b']);
		stop();
	});

	it('should say when a part reached the Catalog', async () => {
		await cx.answer('__catalog_changed', { partId: BATTERY }, 'claude-code');
		expect(cx.$notice.value?.text).toBe('Claude Code added Sample 12 V battery to the Catalog');
	});
});

describe('clientName function', () => {
	it('should give known clients their product name', () => {
		expect(clientName('claude-code')).toBe('Claude Code');
		expect(clientName('codex-mcp-client')).toBe('Codex');
		expect(clientName('my-agent')).toBe('my-agent');
		expect(clientName('')).toBe('An agent');
		expect(clientName(null)).toBe('An agent');
	});
});
