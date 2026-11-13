import { beforeEach, describe, expect, it } from 'vitest';
import { Ok } from 'tuple-result';
import type { TCore } from '@/environment/core';
import type { TAgentBridge, TAgentToolReply, THost } from '@/environment/host/types';
import { ProjectCx } from '@/modules/project/ProjectCx';
import { samplePack } from '@/test-packs';
import { frameOf, runTool, withPortMarkers, type TAgentRenderer, type TSelectionRef, type TToolContext } from './mcp-tools';

const CANVAS = 'canvas-1';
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
	canvasSvg: (canvasId, frame) => `<svg data-canvas="${canvasId}" data-frame="${JSON.stringify(frame)}"/>`
};

let context: TToolContext;
let selection: TSelectionRef[];

beforeEach(() => {
	const project = new ProjectCx(createHost());
	project.setPackLoads([{ origin: 'bundled', location: 'test', pack: samplePack(), issues: [] }]);
	selection = [];
	context = {
		project,
		renderer,
		bridge: null,
		labels: new WeakMap(),
		clients: ['claude-code'],
		view: {
			selection: () => selection,
			setSelection: (items) => {
				selection = items;
			},
			activeCanvasId: () => CANVAS
		}
	};
});

function textOf(reply: TAgentToolReply): string {
	const block = reply.content.find((candidate) => candidate.type === 'text');
	return block?.type === 'text' ? block.text : '';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Replies are JSON, and these tests read into them freely
type TLooseJson = Record<string, any>;

function parsed(reply: TAgentToolReply): TLooseJson {
	return JSON.parse(textOf(reply)) as TLooseJson;
}

async function run(args: unknown): Promise<TAgentToolReply> {
	return (await runTool(context, 'run_command', args)).reply;
}

function placeBattery(): Promise<TAgentToolReply> {
	return run({ name: 'catalog.add', input: { partId: BATTERY, id: 'battery', place: { id: 'a', x: 10, y: 20 } }, label: 'Add the battery' });
}

describe('run_command tool', () => {
	it('should make one Undo step of a call and say what changed', async () => {
		const reply = parsed(await run({
			label: 'Place two batteries',
			commands: [
				{ name: 'catalog.add', input: { partId: BATTERY, id: 'battery', place: { id: 'a', x: 0, y: 0 } } },
				{ name: 'placement.add', input: { id: 'b', canvasId: CANVAS, partId: 'battery', x: 400, y: 0 } }
			]
		}));
		expect(reply['changed'].placements.added).toEqual(['a', 'b']);
		expect(reply['changed'].parts.added).toEqual(['battery']);
		expect(reply['undo'].label).toBe('Place two batteries');
		expect(reply['checks'].error).toBe(0);

		context.project.undo();
		expect(context.project.$document.value.placements).toEqual({});
		expect(context.project.$canUndo.value).toBe(false);
	});

	it('should pin the part with its origin', async () => {
		await placeBattery();
		const part = context.project.$document.value.parts['battery'];
		expect(part?.origin).toEqual({ packId: 'core-sample', version: samplePack().manifest.version });
		expect(part?.definition.id).toBe(BATTERY);
	});

	it('should use the canvas in front when none is named', async () => {
		await placeBattery();
		expect(context.project.$document.value.placements['a']?.canvasId).toBe(CANVAS);
	});

	it('should reuse a part already on the list', async () => {
		await placeBattery();
		const reply = parsed(await run({ name: 'catalog.add', input: { partId: BATTERY, id: 'battery', place: { id: 'b', x: 0, y: 0 } } }));
		expect(reply['changed'].parts).toBeUndefined();
		expect(reply['changed'].placements.added).toEqual(['b']);
	});

	it('should refuse a project ID that means another part', async () => {
		await placeBattery();
		const reply = await run({ name: 'catalog.add', input: { partId: 'core-sample/cable', id: 'battery' } });
		expect(reply.isError).toBe(true);
		expect(parsed(reply)['code']).toBe('conflict');
	});

	it('should answer a bad input with the problem and the shape, and change nothing', async () => {
		const before = context.project.$document.value;
		const reply = await run({ name: 'placement.add', input: { id: 'a', canvasId: CANVAS, partId: 'nope', x: 'left', y: 0, nonsense: 1 } });
		expect(reply.isError).toBe(true);
		const failure = parsed(reply);
		expect(failure['code']).toBe('invalid-input');
		expect(failure['issues'].length).toBeGreaterThan(0);
		expect(failure['inputSchema'].properties.x.type).toBe('number');
		expect(failure['changed']).toBeNull();
		expect(context.project.$document.value).toBe(before);
	});

	it('should stop a batch at the first failure and change nothing', async () => {
		const before = context.project.$document.value;
		const reply = await run({
			commands: [
				{ name: 'catalog.add', input: { partId: BATTERY, id: 'battery', place: { id: 'a', x: 0, y: 0 } } },
				{ name: 'placement.add', input: { id: 'b', canvasId: CANVAS, partId: 'gone', x: 0, y: 0 } }
			]
		});
		expect(reply.isError).toBe(true);
		expect(parsed(reply)['code']).toBe('not-found');
		expect(context.project.$document.value).toBe(before);
		expect(context.project.$canUndo.value).toBe(false);
	});

	it('should name what is close to an unknown command', async () => {
		const failure = parsed(await run({ name: 'placement.teleport', input: {} }));
		expect(failure['code']).toBe('unknown-command');
		expect(failure['similar']).toContain('placement.move');
	});

	it('should leave no Undo step when nothing changed', async () => {
		await placeBattery();
		const reply = parsed(await run({ name: 'placement.move', input: { id: 'a', x: 10, y: 20 } }));
		expect(reply['changed']).toBeNull();
		expect(reply['undo']).toBeNull();
		context.project.undo();
		expect(context.project.$document.value.placements).toEqual({});
	});

	it('should say what is new in the checks', async () => {
		await placeBattery();
		const reply = parsed(await run({ name: 'scenario.setOn', input: { placementId: 'a', isOn: true } }));
		expect(reply['changed']).toEqual({ scenario: true });
		expect(typeof reply['checks'].notVerified).toBe('number');
	});

	it('should need a name or commands, and not both', async () => {
		expect((await run({})).isError).toBe(true);
		expect((await run({ name: 'edit.undo', commands: [{ name: 'edit.undo' }] })).isError).toBe(true);
		expect((await run({ name: 'x', extra: true })).isError).toBe(true);
	});

	it('should refuse a command that must run by itself in a list', async () => {
		const reply = await run({ commands: [{ name: 'edit.undo' }, { name: 'edit.redo' }] });
		expect(parsed(reply)['code']).toBe('invalid-call');
	});
});

describe('who did it', () => {
	it('should record what comes through run_command as an agent\'s', async () => {
		await placeBattery();
		await run({ name: 'part.setFact', input: { id: 'battery', behaviour: 'battery', name: 'nominalVoltage', value: 99, unit: 'V' } });
		const facts = context.project.$document.value.parts['battery']?.definition.behaviours?.find((behaviour) => behaviour.type === 'battery')?.facts;
		expect(facts?.['nominalVoltage']?.by).toBe('agent');
		await run({ name: 'finding.dismiss', input: { instanceKey: 'k', reason: 'Why' } });
		expect(context.project.$document.value.dismissed['k']).toEqual({ by: 'agent', reason: 'Why', against: null });
	});

	it('should make a project-wide condition from an agent a real edit', async () => {
		const reply = parsed(await run({ name: 'project.setConditions', input: { conditions: { ambient: { value: 40, unit: 'degC', source: null } } } }));
		expect(reply['changed']).toEqual({ conditions: true });
		expect(context.project.$document.value.conditions?.['ambient']?.by).toBe('agent');
	});
});

describe('edit.undo command', () => {
	it('should name what it took back, and redo should bring it again', async () => {
		await placeBattery();
		const undone = parsed(await run({ name: 'edit.undo' }));
		expect(undone['undid']).toBe('Add the battery');
		expect(undone['changed'].placements.removed).toEqual(['a']);
		expect(context.project.$document.value.placements).toEqual({});

		const redone = parsed(await run({ name: 'edit.redo' }));
		expect(redone['redid']).toBe('Add the battery');
		expect(Object.keys(context.project.$document.value.placements)).toEqual(['a']);
	});

	it('should refuse to undo the person\'s own edit unless told to', async () => {
		context.project.run('note.add', { id: 'n', canvasId: CANVAS, x: 0, y: 0, text: 'mine' });
		const refused = await run({ name: 'edit.undo' });
		expect(refused.isError).toBe(true);
		expect(parsed(refused)['code']).toBe('persons-edit');
		expect(context.project.$document.value.notes['n']).toBeDefined();

		const forced = parsed(await run({ name: 'edit.undo', input: { isPersonsEdit: true } }));
		expect(forced['undid']).toBe("the person's edit");
		expect(context.project.$document.value.notes['n']).toBeUndefined();
	});

	it('should not bring back the person closing a check, by undo or redo', async () => {
		context.project.run('finding.dismiss', { instanceKey: 'k' });
		context.project.undo();
		const redo = await run({ name: 'edit.redo' });
		expect(parsed(redo)['code']).toBe('persons-closure');
		expect(context.project.$document.value.dismissed).toEqual({});

		context.project.redo();
		context.project.run('finding.restore', { instanceKey: 'k' });
		const undo = await run({ name: 'edit.undo', input: { isPersonsEdit: true } });
		expect(parsed(undo)['code']).toBe('persons-closure');
		expect(context.project.$document.value.dismissed).toEqual({});
	});

	it('should still take back its own edit that reopened what the person closed', async () => {
		context.project.run('finding.dismiss', { instanceKey: 'k' });
		await run({ name: 'finding.restore', input: { instanceKey: 'k' } });
		expect(context.project.$document.value.dismissed).toEqual({});
		await run({ name: 'edit.undo' });
		expect(context.project.$document.value.dismissed).toEqual({ k: { by: 'person', reason: null, against: null } });
	});

	it('should say when there is nothing to take back', async () => {
		expect(parsed(await run({ name: 'edit.undo' }))['note']).toBe('Nothing to undo.');
		expect(parsed(await run({ name: 'edit.redo' }))['note']).toBe('Nothing to redo.');
	});
});

describe('project commands', () => {
	it('should not drop unsaved edits without being told', async () => {
		await placeBattery();
		const refused = await run({ name: 'project.new' });
		expect(parsed(refused)['code']).toBe('unsaved-changes');
		expect(Object.keys(context.project.$document.value.placements)).toEqual(['a']);
		parsed(await run({ name: 'project.new', input: { discardChanges: true } }));
		expect(context.project.$document.value.placements).toEqual({});
	});

	it('should save to a path, and ask for one when the project has no file', async () => {
		const noFile = await run({ name: 'project.save' });
		expect(parsed(noFile)['code']).toBe('no-file');
		const saved = parsed(await run({ name: 'project.saveAs', input: { path: '/tmp/van.yadori' } }));
		expect(saved['file']).toBe('/tmp/van.yadori');
		expect(context.project.$isDirty.value).toBe(false);
		expect(parsed(await run({ name: 'project.save' }))['ok']).toBe(true);
	});

	it('should replace another file only when the person says so, whatever the agent asks', async () => {
		const asked: string[] = [];
		let doesPersonAgree = false;
		const bridge = {
			confirmReplace: async (path: string) => {
				asked.push(path);
				return doesPersonAgree;
			}
		} as unknown as TAgentBridge;
		context = { ...context, bridge };
		const refused = await run({ name: 'project.saveAs', input: { path: '/tmp/other.yadori' } });
		expect(parsed(refused)['code']).toBe('file-exists');
		expect(context.project.$filePath.value).toBeNull();

		// An agent has no way to grant this itself
		const signed = await run({ name: 'project.saveAs', input: { path: '/tmp/other.yadori', overwrite: true } });
		expect(signed.isError).toBe(true);
		expect(context.project.$filePath.value).toBeNull();
		expect(asked).toEqual(['/tmp/other.yadori']);

		doesPersonAgree = true;
		expect(parsed(await run({ name: 'project.saveAs', input: { path: '/tmp/other.yadori' } }))['ok']).toBe(true);
		// Its own file is no surprise
		expect(parsed(await run({ name: 'project.saveAs', input: { path: '/tmp/other.yadori' } }))['ok']).toBe(true);
		expect(asked).toHaveLength(2);
	});

	it('should open a file through the bridge and say when there is none', async () => {
		const noBridge = await run({ name: 'project.open', input: { path: '/tmp/van.yadori' } });
		expect(noBridge.isError).toBe(true);

		const text = JSON.stringify(context.project.$document.value);
		const bridge = { readProject: async (path: string) => Ok({ path, text }) } as unknown as TAgentBridge;
		context = { ...context, bridge };
		const opened = parsed(await run({ name: 'project.open', input: { path: '/tmp/van.yadori' } }));
		expect(opened['file']).toBe('/tmp/van.yadori');
		expect(context.project.$filePath.value).toBe('/tmp/van.yadori');
	});
});

describe('selection.set command', () => {
	it('should select through the view and show in the snapshot', async () => {
		await placeBattery();
		await run({ name: 'selection.set', input: { items: [{ kind: 'placement', id: 'a' }] } });
		const snapshot = parsed((await runTool(context, '__snapshot', {})).reply);
		expect(snapshot['selection']).toEqual([{ kind: 'placement', id: 'a' }]);
		expect(snapshot['activeCanvasId']).toBe(CANVAS);
		expect(snapshot['project'].placements.a.x).toBe(10);
		expect(snapshot['isDirty']).toBe(true);
		expect(snapshot['connectedAgents']).toEqual(['claude-code']);
	});

	it('should refuse a kind it does not know, with the shape', async () => {
		const failure = parsed(await run({ name: 'selection.set', input: { items: [{ kind: 'wormhole', id: 'a' }] } }));
		expect(failure['code']).toBe('invalid-input');
		expect(failure['inputSchema']).toBeDefined();
	});
});

describe('list_commands tool', () => {
	it('should give names first, and schemas when asked', async () => {
		const brief = parsed((await runTool(context, 'list_commands', {})).reply);
		const names = (brief['commands'] as { name: string }[]).map((command) => command.name);
		for (const name of ['part.add', 'placement.add', 'run.add', 'catalog.add', 'edit.undo', 'selection.set', 'project.save']) {
			expect(names).toContain(name);
		}
		expect(brief['commands'][0].inputSchema).toBeUndefined();

		const detailed = parsed((await runTool(context, 'list_commands', { names: ['catalog.add', 'nope'] })).reply);
		expect(detailed['commands'][0].inputSchema.properties.partId).toBeDefined();
		expect(detailed['unknown']).toEqual(['nope']);

		const byPrefix = parsed((await runTool(context, 'list_commands', { prefix: 'run.' })).reply);
		expect(byPrefix['commands'].length).toBeGreaterThan(3);
		expect(byPrefix['commands'].every((command: { name: string }) => command.name.startsWith('run.'))).toBe(true);
	});

	it('should not ask for what a command defaults', async () => {
		const detailed = parsed((await runTool(context, 'list_commands', { names: ['placement.add'] })).reply);
		expect(detailed['commands'][0].inputSchema.required).not.toContain('rotation');
	});
});

describe('__catalog_changed tool', () => {
	it('should reload the packs and confirm the part is there', async () => {
		const found = (await runTool(context, '__catalog_changed', { partId: BATTERY })).reply;
		expect(parsed(found)).toEqual({ inCatalog: true });
		const missing = (await runTool(context, '__catalog_changed', { partId: 'my-parts/gone' })).reply;
		expect(missing.isError).toBe(true);
	});
});

describe('preview tool', () => {
	it('should show a drawing that is not saved yet', async () => {
		const { reply } = await runTool(context, 'preview', { svg: '<svg viewBox="0 0 10 10"></svg>', ports: [{ x: 1, y: 2 }], width: 100 });
		expect(reply.isError).toBe(false);
		expect(reply.content[0]).toEqual({ type: 'image', data: 'cG5n', mimeType: 'image/png' });
	});

	it('should show a part from the Catalog or the parts list', async () => {
		expect((await runTool(context, 'preview', { partId: BATTERY })).reply.isError).toBe(false);
		await placeBattery();
		expect((await runTool(context, 'preview', { partId: 'battery' })).reply.isError).toBe(false);
		const none = (await runTool(context, 'preview', { partId: 'nope' })).reply;
		expect(none.isError).toBe(true);
		const noDrawing = (await runTool(context, 'preview', { partId: 'core-sample/cable' })).reply;
		expect(noDrawing.isError).toBe(true);
		expect(textOf(noDrawing)).toContain('no drawing');
	});

	it('should frame the canvas around what is on it', async () => {
		await placeBattery();
		const { reply } = await runTool(context, 'preview', {});
		expect(reply.isError).toBe(false);
	});

	it('should say when the canvas is not on screen', async () => {
		context = { ...context, renderer: { ...renderer, canvasSvg: () => null } };
		const { reply } = await runTool(context, 'preview', {});
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain("isn't on screen");
	});

	it('should say when a drawing does not render', async () => {
		context = {
			...context,
			renderer: {
				...renderer,
				rasterize: async () => {
					throw new Error('It has no usable viewBox');
				}
			}
		};
		const { reply } = await runTool(context, 'preview', { svg: '<svg/>' });
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('no usable viewBox');
	});
});

describe('withPortMarkers function', () => {
	it('should add rings on a copy and leave a drawing with no ports alone', () => {
		const svg = '<svg viewBox="0 0 70 20"><rect/></svg>';
		expect(withPortMarkers(svg, [])).toBe(svg);
		expect(withPortMarkers(svg, [{ x: 5, y: 6 }])).toContain('<circle cx="5" cy="6" r="1"');
	});
});

describe('run_command with a part', () => {
	const batteryOf = (id: string): TCore.ProjectPart | undefined => context.project.$document.value.parts[id];

	it("should keep a catalog part's facts as the pack's when an agent adds it, by catalog.add or by passing it on", async () => {
		await runTool(context, 'run_command', { name: 'catalog.add', input: { partId: BATTERY, id: 'listed' } });
		expect(batteryOf('listed')?.definition.behaviours?.[0]?.facts?.['nominalVoltage']?.by).toBeUndefined();
		const definition = samplePack().parts.find((part) => part.id === BATTERY);
		const { reply } = await runTool(context, 'run_command', { name: 'part.add', input: { id: 'passed', definition, origin: { packId: samplePack().manifest.id, version: samplePack().manifest.version } } });
		expect(reply.isError).toBeFalsy();
		expect(batteryOf('passed')?.definition.behaviours?.[0]?.facts?.['nominalVoltage']?.by).toBeUndefined();
	});

	it('should mark the facts as the agent\'s when one differs from what the pack says, whatever origin it names', async () => {
		const part = structuredClone(samplePack().parts.find((candidate) => candidate.id === BATTERY));
		if (part == null) {
			throw new Error('The sample pack has no battery');
		}
		part.sources = {};
		part.body = null;
		part.ports = [];
		part.behaviours = [{ type: 'battery', facts: { nominalVoltage: { value: 48, unit: 'V', source: null } } }];
		const { reply } = await runTool(context, 'run_command', { name: 'part.add', input: { id: 'claimed', definition: part, origin: { packId: samplePack().manifest.id, version: samplePack().manifest.version } } });
		expect(reply.isError).toBeFalsy();
		const facts = batteryOf('claimed')?.definition.behaviours?.[0]?.facts;
		expect(facts?.['nominalVoltage']).toMatchObject({ value: 48, by: 'agent' });
	});
});

describe('frameOf function', () => {
	function withPlacements(): TCore.Project {
		const [isOk, , project] = context.project.runAll([
			{ name: 'part.add', input: { id: 'battery', definition: samplePack().parts.find((part) => part.id === BATTERY) } },
			{ name: 'placement.add', input: { id: 'a', canvasId: CANVAS, partId: 'battery', x: 100, y: 100 } },
			{ name: 'placement.add', input: { id: 'b', canvasId: CANVAS, partId: 'battery', x: 1000, y: 100, rotation: 1 } }
		]);
		if (!isOk) {
			throw new Error('Could not set up');
		}
		return project;
	}

	it('should box everything with room around it', () => {
		const frame = frameOf(withPlacements(), CANVAS, null);
		expect(frame).toEqual({ x: 40, y: 40, width: 1220, height: 420 });
	});

	it('should box only what is asked for', () => {
		expect(frameOf(withPlacements(), CANVAS, ['a'])).toEqual({ x: 40, y: 40, width: 420, height: 320 });
	});

	it('should answer null with nothing to frame', () => {
		expect(frameOf(context.project.$document.value, CANVAS, null)).toBeNull();
	});
	describe('run.reroute', () => {
		const portOf = (placementId: string, portId: string) => ({ placementId, portId });

		async function twoParts(): Promise<void> {
			const added = await runTool(context, 'run_command', {
				commands: [
					{ name: 'catalog.add', input: { partId: BATTERY, id: 'battery', place: { id: 'left', x: 0, y: 0 } } },
					{ name: 'placement.add', input: { id: 'middle', canvasId: CANVAS, partId: 'battery', x: 500, y: 0 } },
					{ name: 'placement.add', input: { id: 'right', canvasId: CANVAS, partId: 'battery', x: 1000, y: 0 } }
				]
			});
			expect(added.reply.isError).toBe(false);
		}

		function portsOf(placementId: string): string[] {
			const part = context.project.$document.value.placements[placementId]?.partId ?? '';
			return (context.project.$document.value.parts[part]?.definition.ports ?? []).map((port) => port.id);
		}

		it('should give a new connection a route around what stands between, and a length', async () => {
			await twoParts();
			const [a = '', b = a] = portsOf('left');
			const reply = await runTool(context, 'run_command', {
				commands: [
					{ name: 'run.add', input: { id: 'run', canvasId: CANVAS, conductors: [{ a: portOf('left', a), b: portOf('right', b) }] } },
					{ name: 'run.reroute', input: { ids: ['run'] } }
				]
			});
			expect(reply.reply.isError).toBe(false);
			const run = context.project.$document.value.runs['run'];
			expect(run?.route.length).toBeGreaterThanOrEqual(2);
			expect(run?.length.metres).toBeGreaterThan(0);
			const middle = context.project.$document.value.placements['middle'];
			const route = run?.route ?? [];
			for (let index = 0; index < route.length - 1; index++) {
				const from = route[index] as TCore.Point;
				const to = route[index + 1] as TCore.Point;
				const isOverMiddle = Math.max(from.x, to.x) > (middle?.x ?? 0) && Math.min(from.x, to.x) < (middle?.x ?? 0) + 100 && Math.min(from.y, to.y) > 0 && Math.max(from.y, to.y) < 100;
				expect(isOverMiddle).toBe(false);
			}
		});

		it('should take every connection without ids and name a connection it does not have', async () => {
			await twoParts();
			const [a = '', b = a] = portsOf('left');
			await runTool(context, 'run_command', { name: 'run.add', input: { id: 'run', canvasId: CANVAS, conductors: [{ a: portOf('left', a), b: portOf('middle', b) }] } });
			await runTool(context, 'run_command', { name: 'run.reroute', input: {} });
			expect(context.project.$document.value.runs['run']?.route.length).toBeGreaterThanOrEqual(2);
			const missing = await runTool(context, 'run_command', { name: 'run.reroute', input: { ids: ['gone'] } });
			expect(missing.reply.isError).toBe(true);
			expect(textOf(missing.reply)).toContain('gone');
			const bad = await runTool(context, 'run_command', { name: 'run.reroute', input: { id: 'run' } });
			expect(bad.reply.isError).toBe(true);
		});

		it('should be one Undo step with what it follows', async () => {
			await twoParts();
			const before = context.project.$document.value;
			const [a = '', b = a] = portsOf('left');
			await runTool(context, 'run_command', {
				label: 'Connect',
				commands: [
					{ name: 'run.add', input: { id: 'run', canvasId: CANVAS, conductors: [{ a: portOf('left', a), b: portOf('middle', b) }] } },
					{ name: 'run.reroute', input: {} }
				]
			});
			await runTool(context, 'run_command', { name: 'edit.undo', input: {} });
			expect(context.project.$document.value).toBe(before);
		});
	});
});
