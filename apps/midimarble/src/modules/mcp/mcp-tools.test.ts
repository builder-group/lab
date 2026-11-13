import { readdirSync, readFileSync } from 'node:fs';
import { createState } from 'feature-state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ok } from 'tuple-result';
import { host } from '@/environment';
import { addedPacks, library } from '@/modules/library';
import { BUNDLED_PACKS, DEFAULT_ADDED_PACKS, ownSkin, skinOf, type TLibraryItem, type TPack } from '@/modules/scene';
import { createHistory, createMarble, createProject, type TMarble, type TPiece, type TProject } from '@/modules/project';
import { apply, loadFixture } from '@/modules/project/test-helpers';
import { createSimulator, type TSimulationResult } from '@/modules/simulation';
import { readMenuItem } from '@/modules/studio/menu-bar';
import { StudioCx } from '@/modules/studio';
import { AGENT_COMMAND_EXAMPLES, expandCommands, packsToAdd, SAgentCommand, type TAgentCommand } from './project-commands';
import { busyReason, exportStatus, runTool } from './mcp-tools';

function projectWithHit(): { project: TProject; marbleId: string; hitId: string } {
	const project = createProject({ title: 'Song' });
	const marble = { ...createMarble(0, { x: 0, y: 0 }), hits: [{ id: 'hit1', time: 1, pitch: 60 }] };
	return { project: { ...project, marbles: [marble] }, marbleId: marble.id, hitId: 'hit1' };
}

function resultFor(project: TProject, marbleId: string, hitId: string): TSimulationResult {
	return {
		revision: project.revision,
		duration: project.length,
		marbles: [],
		pieces: [],
		contacts: [],
		hits: [{ marbleId, hitId, targetTime: 1, pieceId: null, dot: { x: 0, y: -1 }, velocity: { x: 0, y: -3 }, actualTime: null, error: null, status: 'open' }],
		stats: { computeMs: 0, reusedUntil: 0, steps: 0 }
	} as unknown as TSimulationResult;
}

/** A studio whose run keeps up with the project, as the simulation worker does */
function studio(): { cx: StudioCx; marbleId: string; hitId: string } {
	const { project, marbleId, hitId } = projectWithHit();
	const cx = new StudioCx();
	cx.$history.set(createHistory(project));
	cx.$path.set('/tmp/Song.marble');
	cx.simulation.$result.set(resultFor(project, marbleId, hitId));
	cx.$history.listen(({ value }) => {
		if (value != null) cx.simulation.$result.set(resultFor(value.present, marbleId, hitId));
	});
	return { cx, marbleId, hitId };
}

function textOf(reply: { content: { type: string; text?: string }[] }): string {
	return reply.content[0]?.text ?? '';
}

describe('MCP tools', () => {
	beforeEach(() => {
		vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 40 });
		// Autosave writes to the browser's storage when a test runs long enough to reach it
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('should answer get_state in short with the agent folder and hit summary', async () => {
		const { cx } = studio();
		const reply = await runTool(cx, 'get_state', {});
		const state = JSON.parse(textOf(reply)) as Record<string, unknown>;
		expect(reply.isError).toBe(false);
		expect(reply.packagePath).toBe('/tmp/Song.marble');
		expect(state['agentFolder']).toBe('/tmp/Song.marble/agent');
		expect((state['marbles'] as { nextOpen: { hitId: string }[] }[])[0]?.nextOpen[0]?.hitId).toBe('hit1');
		expect(state['hits']).toBeTypeOf('string');
		expect(textOf(reply).length).toBeLessThan(3000);
	});

	describe('build.propose and build.accept', () => {
		function proposing(): ReturnType<typeof studio> {
			const made = studio();
			const piece = { id: 'proposed', name: 'Platform 1', type: 'platform', params: {}, angle: 0.2, place: { kind: 'plays', marbleId: made.marbleId, hitId: made.hitId, contactAt: 0.5 } } as TPiece;
			Object.defineProperty(made.cx.simulation, 'assists', { get: () => ({ simulateAssist: () => Promise.resolve(made.cx.simulation.$result.get()), autoPlace: () => Promise.resolve({ piece, angle: 0.2, nextDot: null, computeMs: 1 }) }) });
			return made;
		}

		it('should say what would be placed and change nothing, then land it as one Undo step', async () => {
			const { cx, marbleId, hitId } = proposing();
			const before = cx.project;
			const asked = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.propose', args: { marbleId, hitIds: [hitId], kind: 'platform' } }))) as { changed: boolean; proposalId: string; status: string; pieces: { id: string }[]; notes: { hitId: string }[] };
			expect(asked.changed).toBe(false);
			expect(cx.project).toBe(before);
			expect(asked.status).toBe('fits');
			expect(asked.pieces[0]?.id).toBe('proposed');
			expect(asked.notes[0]?.hitId).toBe(hitId);
			const accepted = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.accept', args: { proposalId: asked.proposalId } }))) as { changed: boolean; undoStep: string };
			expect(accepted.changed).toBe(true);
			expect(accepted.undoStep).toBeTypeOf('string');
			expect(cx.project?.track.pieces.map((piece) => piece.id)).toEqual(['proposed']);
		});

		it("should take a propose without a kind as Next, Build Entire Track's step, and say what it chose", async () => {
			const { cx, marbleId, hitId } = proposing();
			const asked = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.propose', args: { marbleId, hitIds: [hitId] } }))) as { kind: string; chose?: string; status: string; words?: string };
			expect(asked.kind).toBe('step');
			expect(asked.status === 'refused' ? asked.words : asked.chose).toBeTypeOf('string');
		});

		it('should refuse a proposal once the track has changed, and one it never made', async () => {
			const { cx, marbleId, hitId } = proposing();
			const asked = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.propose', args: { marbleId, hitIds: [hitId], kind: 'platform' } }))) as { proposalId: string };
			cx.execute([{ type: 'updateProject', patch: { title: 'Changed' } }]);
			const stale = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.accept', args: { proposalId: asked.proposalId } }))) as { changed: boolean; refused: string };
			expect(stale.changed).toBe(false);
			expect(stale.refused).toBe('The track changed since this was proposed. Propose again.');
			const unknown = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.accept', args: { proposalId: 'nothing' } }))) as { refused: string };
			expect(unknown.refused).toMatch(/no proposal/);
		});
	});

	it("should leave a person's own Build Entire Track running when an agent asks build.stop", async () => {
		const { cx } = studio();
		Object.defineProperty(cx.assist, 'isBuilding', { get: () => true });
		let stopped = false;
		cx.assist.stopBuild = () => void (stopped = true);
		const reply = await runTool(cx, 'run_command', { id: 'build.stop' });
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toMatch(/theirs to stop/);
		expect(stopped).toBe(false);
	});

	it("should end play.range on a pause, so the person's own Play later goes past its end", async () => {
		const { cx } = studio();
		await runTool(cx, 'run_command', { id: 'play.range', args: { from: 0, to: 1 } });
		expect(cx.$playing.get()).toBe(true);
		cx.$playing.set(false);
		cx.$playing.set(true);
		cx.$playhead.set(2);
		expect(cx.$playing.get()).toBe(true);
		cx.$playing.set(false);
	});

	it('should say so when no project is open', async () => {
		const cx = new StudioCx();
		expect(JSON.parse(textOf(await runTool(cx, 'get_state', {})))).toMatchObject({ project: null });
		const reply = await runTool(cx, 'preview_frame', { time: 1 });
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('No project is open');
	});

	it('should report unknown tools and bad arguments in plain words', async () => {
		const { cx } = studio();
		expect(textOf(await runTool(cx, 'nope', {}))).toContain('no tool called nope');
		const bad = await runTool(cx, 'run_command', {});
		expect(bad.isError).toBe(true);
		expect(textOf(bad)).toContain("don't fit");
		expect(textOf(await runTool(cx, 'run_command', { id: 'nope' }))).toContain('list_commands');
		// Connect is the person's: an agent could cut itself off with it
		const connect = await runTool(cx, 'run_command', { id: 'help.connectClaude' });
		expect(connect.isError).toBe(true);
		expect(textOf(connect)).toContain('Agent menu');
		expect(textOf(await runTool(cx, 'list_commands', { filter: 'connect' }))).not.toContain('help.connect');
		// Next is the bar's accept: an agent asks build.propose for the same piece
		const next = await runTool(cx, 'run_command', { id: 'build.next' });
		expect(next.isError).toBe(true);
		expect(textOf(next)).toContain('build.propose');
		expect(textOf(await runTool(cx, 'list_commands', {}))).not.toContain('build.next');
	});

	it('should list commands with whether they can run, and project.execute', async () => {
		const { cx } = studio();
		const { commands } = JSON.parse(textOf(await runTool(cx, 'list_commands', {}))) as { commands: { id: string; canRun?: boolean; needs?: string }[] };
		expect(commands[0]?.id).toBe('project.execute');
		expect(commands.find((command) => command.id === 'edit.undo')?.canRun).toBe(false);
		expect(commands.find((command) => command.id === 'file.open')?.needs).toContain('path');
		const filtered = JSON.parse(textOf(await runTool(cx, 'list_commands', { filter: 'scatter decor' }))) as { commands: { id: string }[] };
		expect(filtered.commands.map((command) => command.id)).toContain('decor.scatter');
	});

	it('should say what is wrong with build.track arguments', async () => {
		const { cx } = studio();
		const unknownHit = await runTool(cx, 'run_command', { id: 'build.track', args: { from: 'no-such-hit' } });
		expect(unknownHit.isError).toBe(true);
		expect(textOf(unknownHit)).toContain('no note called no-such-hit');
		const unknownPiece = await runTool(cx, 'run_command', { id: 'build.track', args: { gapPiece: 'tunnel' } });
		expect(unknownPiece.isError).toBe(true);
		expect(textOf(unknownPiece)).toContain('gapPiece is rail, switchback or chain');
	});

	it('should make one project.execute one named Undo step, shown in Edit > Undo', async () => {
		const { cx, marbleId, hitId } = studio();
		const before = cx.$history.get()?.past.length;
		const reply = await runTool(cx, 'run_command', {
			id: 'project.execute',
			args: { commands: [{ type: 'placePiece', pieceType: 'platform', hit: { marbleId, hitId }, angle: 0.2 }, { type: 'updateProject', patch: { length: 9 } }], label: 'Place Platform' }
		});
		const answer = JSON.parse(textOf(reply)) as { undoStep: string; selection: string[]; hits: string };
		expect(reply.isError).toBe(false);
		expect(answer.undoStep).toBe('Agent: Place Platform');
		expect(answer.hits).toBeTypeOf('string');
		expect(cx.$history.get()?.past.length).toBe((before ?? 0) + 1);

		const placed = cx.project?.track.pieces.find((piece) => piece.id === answer.selection[0]);
		expect(placed?.type).toBe('platform');
		expect(placed?.angle).toBe(0.2);
		expect(cx.undoLabel).toBe('Agent: Place Platform');
		expect(cx.$notice.get()?.message).toBe('Agent: Place Platform');
		expect(cx.$notice.get()?.actions?.some((action) => action.isUndo === true)).toBe(true);
		expect(readMenuItem(cx, { command: 'edit.undo' }, false).title).toBe('Undo Agent: Place Platform');

		cx.undo();
		expect(cx.project?.track.pieces.some((piece) => piece.id === answer.selection[0])).toBe(false);
		expect(cx.undoLabel).toBeNull();
		expect(readMenuItem(cx, { command: 'edit.redo' }, false).title).toBe('Redo Agent: Place Platform');
		expect(readMenuItem(cx, { command: 'edit.undo' }, false).title).toBe('Undo');
	});

	it('should keep a person\'s edits in their own steps, named by what changed', async () => {
		const { cx } = studio();
		await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'updateProject', patch: { length: 9 } }] } });
		const steps = cx.$history.get()?.past.length ?? 0;
		cx.execute([{ type: 'updateProject', patch: { length: 8 } }]);
		expect(cx.$history.get()?.past.length).toBe(steps + 1);
		expect(cx.undoLabel).toBe('Change Length');
	});

	it('should refuse an invalid batch without changing the project', async () => {
		const { cx, marbleId } = studio();
		const project = cx.project;
		const reply = await runTool(cx, 'run_command', {
			id: 'project.execute',
			args: { commands: [{ type: 'updateProject', patch: { length: 9 } }, { type: 'placePiece', pieceType: 'nope', hit: { marbleId, hitId: 'hit1' } }] }
		});
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('no piece called nope');
		expect(cx.project).toBe(project);
		expect((await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'hack' }] } })).isError).toBe(true);
	});

	it('should run a registered command and report one that can\'t run', async () => {
		const { cx } = studio();
		const undo = await runTool(cx, 'run_command', { id: 'edit.undo' });
		expect(undo.isError).toBe(true);
		expect(textOf(undo)).toContain("can't run right now");
		// A panel command points at the command that takes its answers, now that songs come in through file.importMidi
		const panel = await runTool(cx, 'run_command', { id: 'file.replaceSong' });
		expect(textOf(panel)).toContain('file.importMidi with args.path');
		const selected = await runTool(cx, 'run_command', { id: 'edit.deselect', args: { select: ['a'] } });
		expect(selected.isError).toBe(true);
		expect(textOf(selected)).toContain('Nothing can be selected as a');
	});

	it('should say what Add Pack needs rather than open Packs…, which film.packs does', async () => {
		const { cx } = studio();
		const reply = await runTool(cx, 'run_command', { id: 'film.addPack' });
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('args.name');
		expect(cx.library.$isPacksOpen.get()).toBe(false);
	});

	it('should answer build.rebuildFrom only when its build is done, and say what it needs without a target', async () => {
		const { cx, marbleId, hitId } = studio();
		let bowlBuild: () => void = () => undefined;
		const buildTrack = vi.fn(() => new Promise<null>((resolve) => (bowlBuild = () => resolve(null))));
		const key = `hit:${marbleId}:${hitId}`;
		const assist = { $building: createState(null), get rebuildTarget() { return cx.$selection.get().includes(key) ? { marbleId, hitId } : null; }, buildTrack, isBuilding: false, isAnswering: false };
		Object.assign(cx, { assist });
		cx.$trackCx.set({} as never);
		cx.$workspace.set('track');

		const missing = await runTool(cx, 'run_command', { id: 'build.rebuildFrom' });
		expect(missing.isError).toBe(true);
		expect(textOf(missing)).toContain('Rebuild From Here needs a note');
		expect(buildTrack).not.toHaveBeenCalled();

		let isAnswered = false;
		const answer = runTool(cx, 'run_command', { id: 'build.rebuildFrom', args: { select: [key] } }).then((reply) => {
			isAnswered = true;
			return reply;
		});
		await vi.advanceTimersByTimeAsync(1000);
		expect(buildTrack).toHaveBeenCalledWith({ marbleId, hitId });
		expect(isAnswered).toBe(false);
		bowlBuild();
		expect((await answer).isError).toBe(false);
	});

	it('should show the running build and its result in get_state', async () => {
		const { cx } = studio();
		const lastBuild = { message: 'Built' };
		Object.assign(cx, { assist: { $building: createState({ done: 2, total: 5 }), $lastBuild: { get: () => lastBuild } } });
		const state = JSON.parse(textOf(await runTool(cx, 'get_state', {})));
		expect(state.building).toEqual({ done: 2, total: 5 });
		expect(state.lastBuild).toEqual(lastBuild);
	});

	it('should select by key with edit.select, and show the Wall and physics in get_state', async () => {
		const { cx, marbleId } = studio();
		const reply = await runTool(cx, 'run_command', { id: 'edit.select', args: { select: ['wall'] } });
		expect(JSON.parse(textOf(reply))).toMatchObject({ selection: ['wall'], changed: false });
		const state = JSON.parse(textOf(await runTool(cx, 'get_state', {})));
		expect(state.selection).toEqual([{ kind: 'layer', key: 'wall' }]);
		expect(state.gravity).toEqual({ value: 0.25, default: 0.25, range: [0.05, 2] });
		expect(state.wall).toMatchObject({ own: {} });
		expect((state.wall as { kind: string }).kind).toBeTypeOf('string');
		expect(state.marbles[0]).toMatchObject({ marbleId, hitColumns: ['hitId', 'time', 'note', 'status', 'x', 'y', 'songId'], hitList: [['hit1', 1, 'C4', 'open', 0, -1, null]] });
	});

	it('should select a marble by its ID and a Text by its key', async () => {
		const { cx, marbleId } = studio();
		await runTool(cx, 'run_command', { id: 'film.addText', args: { text: 'Hello', place: 'screen' } });
		const titleId = `decor:${cx.project?.film.decor[0]?.id ?? ''}`;
		const reply = await runTool(cx, 'run_command', { id: 'edit.select', args: { select: [marbleId, titleId] } });
		expect(reply.isError).toBe(false);
		const state = JSON.parse(textOf(await runTool(cx, 'get_state', {})));
		expect(state.selection).toMatchObject([{ kind: 'marble', id: marbleId }, { kind: 'decor', key: titleId }]);
	});

	it("should refuse a command's wrong fields, naming them, with no Undo step", async () => {
		const { cx } = studio();
		const before = cx.$history.get();
		for (const command of [{ type: 'updateProject', gravity: 0.4 }, { type: 'updateProject', foo: 1 }, { type: 'updateProject', patch: { foo: 1 } }, { type: 'updateMarble', marbleId: 'x', patch: { release: {} } }]) {
			const reply = await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [command] } });
			expect(reply.isError).toBe(true);
			expect(textOf(reply)).toContain("doesn't fit");
		}
		expect(cx.$history.get()).toBe(before);
		const moved = await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'updateProject', patch: { gravity: 0.4 } }] } });
		expect(JSON.parse(textOf(moved)).changed).toBe(true);
		expect(cx.project?.gravity).toBe(0.4);
	});

	it('should say when commands change nothing, and make no Undo step', async () => {
		const { cx } = studio();
		const before = cx.$history.get();
		const gravity = cx.project?.gravity;
		const reply = await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'updateProject', patch: { gravity } }] } });
		expect(JSON.parse(textOf(reply)).changed).toBe(false);
		expect(cx.$history.get()).toBe(before);
	});

	it('should tell a marble to set its start, not a place', async () => {
		const { cx } = studio();
		const marble = cx.project?.marbles[0];
		const reply = await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'updateMarble', marbleId: marble?.id, patch: { place: { kind: 'free', position: { x: 1, y: 1 } } } }] } });
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain("updateMarble doesn't fit");
		expect(textOf(reply)).toContain('start: { position');
	});

	it('should show the project under the names of its fields in get_state', async () => {
		const { cx, marbleId } = studio();
		vi.spyOn(host, 'sourceUrl').mockReturnValueOnce('asset://audio/song.wav');
		vi.spyOn(host, 'readFile').mockResolvedValueOnce(Ok(new ArrayBuffer(4)));
		await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'addSong', song: { id: 'song-1', name: 'Song.wav', kind: 'audio', path: 'audio/song.wav', start: 1, backing: [] } }] } });
		const state = JSON.parse(textOf(await runTool(cx, 'get_state', {})));
		expect(state.project.format).toEqual({ width: 9, height: 16 });
		expect(state.quality).toBe('final');
		expect(state.song.songs).toEqual([{ id: 'song-1', name: 'Song.wav', kind: 'audio', start: 1, backingNotes: 0 }]);
		expect(state.marbles[0]).toMatchObject({ marbleId, start: { x: 0, y: 0 } });
		expect(state.camera).toEqual({ auto: true, distance: 0.55, tilt: 0.56, sway: 0, shots: [] });
	});

	it('should set Gravity from args.value and refuse it without one', async () => {
		const { cx } = studio();
		const reply = await runTool(cx, 'run_command', { id: 'marble.speed', args: { value: 0.7 } });
		expect(JSON.parse(textOf(reply)).changed).toBe(true);
		expect(cx.project?.gravity).toBe(0.7);
		expect((await runTool(cx, 'run_command', { id: 'marble.speed', args: {} })).isError).toBe(true);
	});

	it('should name what Undo takes back', async () => {
		const { cx } = studio();
		await runTool(cx, 'run_command', { id: 'marble.speed', args: { value: 0.7 } });
		const reply = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'edit.undo' })));
		expect(reply.undid).toBe('Agent: Gravity');
		expect(reply.changed).toBe(true);
	});

	it('should answer a command whose work goes on, such as Fit to Song, only once that work is done', async () => {
		// Prepare: a Fit to Song that lands its edit a second later
		const { cx } = studio();
		vi.spyOn(cx.commands, 'isEnabled').mockReturnValue(true);
		vi.spyOn(cx, 'fitToSong').mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, 1000));
			cx.execute([{ type: 'updateProject', patch: { length: 7 } }]);
		});

		// Act
		const reply = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'film.fitToSong' }))) as Record<string, unknown>;

		// Assert: the edit is this call's Undo step, not the next one's
		expect(reply['changed']).toBe(true);
		expect(reply['undoStep']).toBe('Agent: Fit to Song');
		expect(cx.project?.length).toBe(7);
		vi.restoreAllMocks();
	});

	it("should take back an agent's whole batch with edit.undo, bring it back with edit.redo, and point a guess at them", async () => {
		// Prepare: one project.execute of two edits
		const { cx } = studio();
		const before = cx.project;
		await runTool(cx, 'run_command', { id: 'project.execute', args: { label: 'Rename and Lengthen', commands: [{ type: 'updateProject', patch: { title: 'New' } }, { type: 'updateProject', patch: { length: 9 } }] } });

		// Act
		const undid = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'edit.undo' }))) as Record<string, unknown>;
		const undone = cx.project;
		const redid = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'edit.redo' }))) as Record<string, unknown>;

		// Assert
		expect(undid['undid']).toBe('Agent: Rename and Lengthen');
		expect(undone).toMatchObject({ title: before?.title, length: before?.length });
		expect(redid['redid']).toBe('Agent: Rename and Lengthen');
		expect(cx.project).toMatchObject({ title: 'New', length: 9 });
		expect(textOf(await runTool(cx, 'run_command', { id: 'undo' }))).toContain('Did you mean edit.undo?');
		expect(textOf(await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'undo' }] } }))).toContain("run_command('edit.undo')");
	});

	function execute(cx: StudioCx, ...commands: unknown[]): ReturnType<typeof runTool> {
		return runTool(cx, 'run_command', { id: 'project.execute', args: { commands } });
	}

	function marbleOf(cx: StudioCx): TMarble {
		return cx.project?.marbles[0] as TMarble;
	}

	function marbleSkinOf(cx: StudioCx) {
		return ownSkin(cx.project!.film, { kind: 'marble', id: marbleOf(cx).id });
	}

	function skinItem(id: string, pieceType: string): TLibraryItem {
		return { id, scope: 'project', path: `/x/${id}`, blendPath: `/x/${id}/asset.blend`, previewUrl: null, manifest: { id, label: id, role: 'skin', pieceType }, manifestError: null } as unknown as TLibraryItem;
	}

	describe('skins', () => {
		it.each(['marble:glass', 'marble:metal', 'marble:magic'])('should put %s on a marble from the command to the scene Blender reads', async (skin) => {
			const { cx } = studio();
			const marble = marbleOf(cx);
			const reply = await execute(cx, { type: 'applySkin', assetId: skin, ids: [marble.id] });
			expect(reply.isError).toBe(false);
			expect(marbleSkinOf(cx)?.assetId).toBe(skin);
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { marbles: { skin: string }[] };
			expect(state.marbles[0]?.skin).toBe(skin);
		});

		it('should refuse a skin that does not exist, or fit, with the ones that do', async () => {
			const { cx } = studio();
			const marble = marbleOf(cx);
			for (const assetId of ['marble:nosuchthing', 'platform:copper', 'rail:gold', 'gift-red']) {
				const reply = await execute(cx, { type: 'applySkin', assetId, ids: [marble.id] });
				expect(reply.isError, assetId).toBe(true);
				expect(marbleSkinOf(cx)).toBeUndefined();
			}
			expect(textOf(await execute(cx, { type: 'applySkin', assetId: 'marble:nosuchthing', pieceType: 'marble' }))).toContain('marble:glass');
			expect(textOf(await execute(cx, { type: 'applySkin', assetId: 'platform:copper', pieceType: 'marble' }))).toContain("can't dress a Marble");
			expect((await execute(cx, { type: 'applySkin', assetId: 'marble:glass', ids: ['nobody'] })).isError).toBe(true);
			expect((await execute(cx, { type: 'setSkin', target: { kind: 'marble', id: marble.id }, skin: { assetId: 'marble:nope' } })).isError).toBe(true);
			expect((await execute(cx, { type: 'setSkin', target: { kind: 'marble', id: 'nobody' }, skin: { assetId: 'marble:glass' } })).isError).toBe(true);
		});

		it('should take a marble skin from the library, and no other piece type', async () => {
			const { cx } = studio();
			cx.library.$projectItems.set([skinItem('green-glass', 'marble'), skinItem('gift-red', 'platform')]);
			const marble = marbleOf(cx);
			expect((await execute(cx, { type: 'applySkin', assetId: 'gift-red', ids: [marble.id] })).isError).toBe(true);
			expect((await execute(cx, { type: 'applySkin', assetId: 'green-glass', ids: [marble.id] })).isError).toBe(false);
			expect(marbleSkinOf(cx)?.assetId).toBe('green-glass');
		});

		it('should list every built-in skin and the library in list_commands', async () => {
			const { cx } = studio();
			cx.library.$projectItems.set([skinItem('green-glass', 'marble')]);
			const listed = JSON.parse(textOf(await runTool(cx, 'list_commands', {}))) as { skins: { builtIn: Record<string, { id: string; label: string; from: string }[]>; library: { id: string; fits: string }[] } };
			const ids = (part: string): string[] => listed.skins.builtIn[part]?.map((skin) => skin.id) ?? [];
			expect(ids('marble')).toEqual(expect.arrayContaining(['marble:glass', 'marble:contrast', 'marble:glass-green']));
			expect(ids('rail')).toEqual(expect.arrayContaining(['rail:chrome', 'rail:candy']));
			expect(listed.skins.builtIn['platform']).toContainEqual({ id: 'platform:gift', label: 'Gift', from: 'Christmas Pack' });
			// Old ids are only read from older projects
			expect(ids('platform')).not.toContain('platform:device-dark');
			expect(listed.skins.library).toEqual([expect.objectContaining({ id: 'green-glass', fits: 'marble' })]);
		});
	});

	describe('null in a nested field', () => {
		it('should clear a camera, wall, Key Light and theme field, back to the theme\'s', async () => {
			// Prepare
			const { cx, marbleId } = studio();
			await execute(cx, { type: 'updateFilm', film: { camera: { turn: 1.2, focusMarbleId: marbleId }, wall: { color: '#112233' }, lights: { key: { exposure: 1, bloom: 0.2 } }, theme: { glowColor: '#00ff88' } } });

			// Act
			const reply = await execute(cx, { type: 'updateFilm', film: { camera: { turn: null, focusMarbleId: null }, wall: { color: null }, lights: { key: { exposure: null } }, theme: { glowColor: null } } });

			// Assert
			expect(reply.isError).toBe(false);
			const film = cx.project?.film;
			expect(film?.camera).not.toHaveProperty('turn');
			expect(film?.camera).not.toHaveProperty('focusMarbleId');
			expect(film?.wall).not.toHaveProperty('color');
			expect(film?.lights.key).not.toHaveProperty('exposure');
			expect(film?.lights.key).toMatchObject({ bloom: 0.2 });
			expect(film?.theme).not.toHaveProperty('glowColor');
		});

		it('should say what file.open needs, not the parser\'s report', async () => {
		const { cx } = studio();
		const reply = await runTool(cx, 'run_command', { id: 'file.open', args: {} });
		expect(textOf(reply)).toContain('Open Project… needs args.path');
		expect(textOf(reply)).not.toContain('invalid_type');
	});

	it('should not leave a question for no one: an agent\'s Revert goes ahead, as one more Undo step', async () => {
			const { cx } = studio();
			let answer: boolean | null = null;
			await cx.runAgentStep('Revert', async () => {
				answer = await cx.confirm({ question: 'Revert?', detail: '', action: 'Revert' });
			});
			expect(answer).toBe(true);
			expect(cx.$confirmPrompt.get()).toBeNull();
		});

	it("should clear a start's velocity, and point a skin given on a body to the film's setSkin", async () => {
			// Prepare
			const { cx, marbleId } = studio();
			await execute(cx, { type: 'updateMarble', marbleId, patch: { start: { velocity: { x: 0.1, y: 0 } } } });

			// Act
			const reply = await execute(cx, { type: 'updateMarble', marbleId, patch: { start: { velocity: null } } });
			const onBody = await execute(cx, { type: 'updateMarble', marbleId, patch: { skin: { variant: 'a' } } } as never);

			// Assert
			expect(reply.isError).toBe(false);
			expect(marbleOf(cx).start).not.toHaveProperty('velocity');
			expect(onBody.isError).toBe(true);
			expect(textOf(onBody)).toContain('setSkin');
		});

		it('should refuse null on a field that must have a value', async () => {
			// Prepare
			const { cx, marbleId } = studio();

			// Act
			const reply = await execute(cx, { type: 'updateMarble', marbleId, patch: { start: { position: null } } });

			// Assert
			expect(reply.isError).toBe(true);
			expect(textOf(reply)).toContain('position');
		});
	});

	describe('updateFilm', () => {
		it('should refuse an unknown theme and name the ones there are', async () => {
			const { cx } = studio();
			const reply = await execute(cx, { type: 'applyTheme', theme: 'theme-nope' });
			expect(reply.isError).toBe(true);
			expect(textOf(reply)).toContain('There is no theme theme-nope');
			expect(textOf(reply)).toContain('pegboard');
			expect(cx.project?.film.theme.base).not.toBe('theme-nope');
		});

		it('should change only the fields it names', async () => {
			const { cx } = studio();
			const before = cx.project?.film.camera.distance;
			await execute(cx, { type: 'updateFilm', film: { camera: { sway: 0.5 }, wall: { color: '#f6e3b8' }, lights: { key: { color: '#ffd08a' } } } });
			await execute(cx, { type: 'updateFilm', film: { wall: { kind: 'plain' }, lights: { key: { strength: 3 } } } });
			expect(cx.project?.film.camera.sway).toBe(0.5);
			expect(cx.project?.film.camera.distance).toBe(before);
			expect(cx.project?.film.wall).toEqual({ color: '#f6e3b8', kind: 'plain' });
			expect(cx.project?.film.lights.key).toEqual({ color: '#ffd08a', strength: 3 });
		});

		it("should change the theme's parts it names and keep the others", async () => {
			// Prepare
			const { cx } = studio();
			await execute(cx, { type: 'applyTheme', theme: 'studio' }, { type: 'updateFilm', film: { theme: { parts: { platform: { skin: 'platform:gift' }, rail: { skin: 'rail:candy' }, marble: { skin: 'marble:glass', colorSource: 'marble' } } } } });

			// Act
			const reply = await execute(cx, { type: 'updateFilm', film: { theme: { parts: { marble: { skin: 'marble:deep' } } } } });
			await execute(cx, { type: 'updateFilm', film: { theme: { parts: { rail: null } } } });

			// Assert
			expect(reply.isError).toBe(false);
			expect(cx.project?.film.theme.parts).toEqual({ platform: { skin: 'platform:gift' }, marble: { skin: 'marble:deep', colorSource: 'marble' } });
		});

		it('should say what is wrong with the field that is wrong', async () => {
			const { cx } = studio();
			expect(textOf(await execute(cx, { type: 'updateFilm', film: { lights: { fill: {} } } }))).toContain('lights has key and added');
			expect(textOf(await execute(cx, { type: 'updateFilm', film: { camera: { zoom: 0.5 } } }))).toContain('sway');
			expect(textOf(await execute(cx, { type: 'updateFilm', film: { wall: { paint: '#fff' } } }))).toContain('kind plain');
			const unknown = textOf(await execute(cx, { type: 'updateFilm', film: { sky: {} } }));
			expect(unknown).toContain('film takes theme, wall, lights, camera');
			expect(unknown).not.toContain("theme: 'studio' } }.");
		});

		it("should apply an added Pack's theme by its id", async () => {
			const { cx } = studio();
			const theme = { id: 'theme-pack', name: 'Golden', base: 'studio', wall: { color: '#ffefc8' } };
			addedPacks.set([{ id: 'xmas', name: 'Christmas', version: '1.0', themes: [theme], items: [], builtInDecor: [] } as unknown as TPack]);
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { packThemes: { id: string; pack: string }[] };
			expect(state.packThemes).toEqual([{ id: 'theme-pack', name: 'Golden', pack: 'Christmas' }]);
			expect((await execute(cx, { type: 'applyTheme', theme: 'theme-pack' })).isError).toBe(false);
			expect(cx.project?.film.theme).toMatchObject({ base: 'studio', pack: { packName: 'Christmas', themeId: 'theme-pack', themeName: 'Golden' } });
			// The Pack theme's wall is its own look, under any change the project makes on the Wall
			expect(cx.project?.film.theme.wall?.color).toBe('#ffefc8');
			expect(cx.project?.film.wall.color).toBeUndefined();
			addedPacks.set([...DEFAULT_ADDED_PACKS]);
		});
	});

	describe('songs', () => {
		it('should trim a song as a person drags its ends, and report the trim in get_state', async () => {
			// Prepare: a MIDI song at 0 with a Backing note at 0.5 s and the marble's notes at 1 and 2 s tied to it
			const { cx, marbleId, hitId } = studio();
			cx.execute([
				{ type: 'addSong', song: { id: 'song-1', name: 'tune.mid', kind: 'midi', path: 'audio/tune.mid', start: 0, backing: [{ id: 'b1', time: 0.5, pitch: 40, duration: 0.2 }] } },
				{ type: 'upsertHits', marbleId, hits: [{ id: hitId, time: 1, pitch: 60, songId: 'song-1' }, { id: 'hit2', time: 2, pitch: 62, songId: 'song-1' }] }
			]);

			// Act: play 0.75 to 1.5 s of the file
			const reply = await execute(cx, { type: 'trimSong', songId: 'song-1', start: 0.75, end: 1.5 });

			// Assert: the song moved 0.25 s earlier so it still begins at 0.5 s, its notes with it; the one after its end is kept
			expect(reply.isError).toBe(false);
			expect(cx.project?.songs[0]).toMatchObject({ start: -0.25, trimStart: 0.75, trimEnd: 1.5 });
			expect(marbleOf(cx).hits.map((hit) => hit.time)).toEqual([0.75, 1.75]);
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { song: { songs: Record<string, unknown>[] } };
			expect(state.song.songs[0]).toMatchObject({ trim: { start: 0.75, end: 1.5 }, plays: { from: 0.5, to: 1.25 }, notesOutside: 1 });
			// A trim to the whole file again is the song as it was
			await execute(cx, { type: 'trimSong', songId: 'song-1', start: null, end: null });
			expect(cx.project?.songs[0]?.start).toBe(0);
			expect(marbleOf(cx).hits.map((hit) => hit.time)).toEqual([1, 2]);
		});
	});

	describe('marbles and titles', () => {
		it('should name the real commands in errors', async () => {
			const { cx } = studio();
			const reply = textOf(await execute(cx, { type: 'setComponent', entityId: marbleOf(cx).id, component: { name: 'walltext', value: {} } }));
			expect(reply).toContain('updatePiece');
			expect(reply).toContain('updateFilm');
		});

		it('should change a marble color without a radius, and warn when a radius changes', async () => {
			const { cx } = studio();
			const id = marbleOf(cx).id;
			const radius = marbleOf(cx).radius;
			const color = JSON.parse(textOf(await execute(cx, { type: 'updateMarble', marbleId: id, patch: { labelColor: '#22ff66' } }))) as { notices?: string[] };
			expect(marbleOf(cx).labelColor).toBe('#22ff66');
			expect(marbleOf(cx).radius).toBe(radius);
			expect(color.notices).toBeUndefined();
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { marbles: { radius: number; labelColor: string }[] };
			expect(state.marbles[0]).toMatchObject({ radius, labelColor: '#22ff66' });
			const bigger = JSON.parse(textOf(await execute(cx, { type: 'updateMarble', marbleId: id, patch: { radius: 0.0125 } }))) as { notices: string[] };
			expect(bigger.notices[0]).toContain('radius changes the run');
			expect((await execute(cx, { type: 'updateMarble', marbleId: id, patch: { radius: 1.2 } })).isError).toBe(true);
		});

		it('should keep what a person edits while the call waits for the run', async () => {
			// Prepare
			const { cx } = studio();
			const camera = cx.project?.film.camera;
			if (camera == null) throw new Error('Missing camera');

			// Act
			const replying = execute(cx, { type: 'updateFilm', film: { camera: { distance: 0.6 } } });
			await vi.advanceTimersByTimeAsync(100);
			cx.execute([{ type: 'updateFilm', film: { camera: { ...camera, tilt: 0.9 } } }]);
			await replying;

			// Assert
			expect(cx.project?.film.camera).toMatchObject({ distance: 0.6, tilt: 0.9 });
		});

		it("should give a MIDI song's notes of a marble an agent deletes back to Backing, as Delete Marble does", async () => {
			// Prepare: the marble's note is a MIDI song's, and another marble stays
			const { cx, marbleId, hitId } = studio();
			const song = { id: 'song-1', name: 'tune.mid', kind: 'midi' as const, start: 0, backing: [] };
			cx.execute([
				{ type: 'addSong', song },
				{ type: 'upsertHits', marbleId, hits: [{ id: hitId, time: 1, pitch: 60, songId: song.id }] },
				{ type: 'addMarble', marble: createMarble(1, { x: 0.1, y: 0 }, 'marble-kept') }
			]);

			// Act
			const reply = await execute(cx, { type: 'removeMarble', marbleId });

			// Assert
			expect(reply.isError).toBe(false);
			expect(cx.project?.marbles.map((marble) => marble.id)).toEqual(['marble-kept']);
			expect(cx.project?.songs[0]?.backing).toEqual([{ id: hitId, time: 1, pitch: 60 }]);
		});

		it('should refuse ids that are not there and fonts a Text can not use', async () => {
			const { cx } = studio();
			expect(textOf(await execute(cx, { type: 'removePieces', pieceIds: ['nobody'] }))).toContain('There is nothing called nobody');
			expect((await execute(cx, { type: 'removeMarble', marbleId: 'nope' })).isError).toBe(true);
			expect((await execute(cx, { type: 'removeSong', songId: 'nope' })).isError).toBe(true);
			// A Text is held to the fonts Blender can draw
			await runTool(cx, 'run_command', { id: 'film.addText', args: { text: 'Hello' } });
			const decor = cx.project?.film.decor.map((item) => (item.text != null ? { ...item, text: { ...item.text, font: 'Georgia' } } : item));
			expect(textOf(await execute(cx, { type: 'updateFilm', film: { decor } }))).toContain("isn't a font");
		});
	});

	describe('references', () => {
		const platform = (id: string, marbleId: string, hitId: string): TPiece => ({ id, name: id, type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId, hitId, contactAt: 0.5 } });
		const other = { ...createMarble(1, { x: 0.3, y: 0 }, 'other'), hits: [] };

		it('should take a platform along when assignHits gives its hit to another marble', async () => {
			// Prepare
			const { cx, marbleId, hitId } = studio();
			await execute(cx, { type: 'addMarble', marble: other }, { type: 'addPiece', piece: platform('tied', marbleId, hitId) });

			// Act
			const reply = await execute(cx, { type: 'assignHits', hitIds: [hitId], marbleId: 'other' });

			// Assert
			expect(reply.isError).toBe(false);
			expect(cx.project?.track.pieces[0]?.place).toMatchObject({ marbleId: 'other', hitId });
		});

		it('should remove the platform when assignHits gives its hit to Backing', async () => {
			// Prepare
			const { cx, marbleId, hitId } = studio();
			await execute(cx, { type: 'addPiece', piece: platform('tied', marbleId, hitId) });

			// Act
			await execute(cx, { type: 'assignHits', hitIds: [hitId], marbleId: 'backing' });

			// Assert
			expect(cx.project?.track.pieces).toEqual([]);
		});

		it('should remove the platform with its hit on removeHits', async () => {
			// Prepare
			const { cx, marbleId, hitId } = studio();
			await execute(cx, { type: 'addPiece', piece: platform('tied', marbleId, hitId) });

			// Act
			const reply = await execute(cx, { type: 'removeHits', marbleId, hitIds: [hitId] });

			// Assert
			expect(reply.isError).toBe(false);
			expect(marbleOf(cx).hits).toEqual([]);
			expect(cx.project?.track.pieces).toEqual([]);
		});

		it('should refuse what names a marble, hit, piece, song or file that is not there, naming it', async () => {
			// Prepare
			const { cx, marbleId, hitId } = studio();
			await execute(cx, { type: 'addPiece', piece: platform('kept', marbleId, hitId) });
			const refusals: [unknown, string][] = [
				[{ type: 'addPiece', piece: platform('a', 'ghost-marble', hitId) }, 'ghost-marble'],
				[{ type: 'addPiece', piece: platform('b', marbleId, 'ghost-hit') }, 'ghost-hit'],
				[{ type: 'addPiece', piece: { ...platform('c', marbleId, hitId), type: 'nonsense' } }, 'nonsense'],
				[{ type: 'updatePiece', pieceId: 'kept', patch: { place: { kind: 'plays', marbleId: 'ghost-marble', hitId, contactAt: 0.5 } } }, 'ghost-marble'],
				[{ type: 'updatePiece', pieceId: 'kept', patch: { place: { kind: 'plays', marbleId, hitId: 'ghost-hit', contactAt: 0.5 } } }, 'ghost-hit'],
				[{ type: 'updatePiece', pieceId: 'kept', patch: { type: 'nonsense' } }, 'nonsense'],
				[{ type: 'addGroup', group: { id: 'g', name: 'G', marbleId: 'ghost-marble', pieceIds: ['kept'] } }, 'ghost-marble'],
				[{ type: 'addGroup', group: { id: 'g', name: 'G', pieceIds: ['ghost-piece'] } }, 'ghost-piece'],
				[{ type: 'upsertHits', marbleId, hits: [{ id: 'new', time: 2, songId: 'ghost-song' }] }, 'ghost-song'],
				[{ type: 'assignHits', hitIds: ['ghost-hit'], marbleId }, 'ghost-hit'],
				[{ type: 'addSong', song: { id: 's', name: 'S', kind: 'audio', path: 'audio/ghost.wav', start: 0, backing: [] } }, 'audio/ghost.wav'],
				[{ type: 'updateProject', patch: { length: 1e9 } }, '1000000000']
			];
			const before = cx.project;

			// Act
			for (const [command, named] of refusals) {
				const reply = await execute(cx, command);

				// Assert
				expect(reply.isError).toBe(true);
				expect(textOf(reply)).toContain(named);
				expect(cx.project).toBe(before);
			}
		});

		it('should let an agent keep a length past the limit that a long song set, but go no further', async () => {
			// Prepare
			const { cx } = studio();
			const longSong = 2 * 3600;
			cx.execute([{ type: 'updateProject', patch: { length: longSong } }]);

			// Act
			const same = await execute(cx, { type: 'updateProject', patch: { length: longSong, title: 'Long' } });
			const further = await execute(cx, { type: 'updateProject', patch: { length: longSong + 1 } });

			// Assert
			expect(same.isError).toBe(false);
			expect(further.isError).toBe(true);
			expect(cx.project?.length).toBe(longSong);
		});

		it('should still let an agent skin a piece tied to a hit that is gone', async () => {
			// Prepare
			const { cx, marbleId } = studio();
			const stray = platform('stray', marbleId, 'gone');
			cx.execute([{ type: 'addPiece', piece: stray }]);

			// Act
			const reply = await execute(cx, { type: 'updatePiece', pieceId: 'stray', patch: { name: 'Renamed' } });

			// Assert
			expect(reply.isError).toBe(false);
		});
	});

	describe('titles and shots', () => {
		it('should add a Text on the screen with its words, readable in get_state', async () => {
			const { cx } = studio();
			const reply = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'film.addText', args: { text: 'Jingle Bells', place: 'screen', style: 'songName', color: '#112233', plate: true } }))) as { changed: boolean };
			expect(reply.changed).toBe(true);
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { decor: { texts: { text: string; place: string; style: string }[] } };
			expect(state.decor.texts).toEqual([expect.objectContaining({ text: 'Jingle Bells', place: 'screen', style: 'songName' })]);
			expect(cx.project?.film.decor[0]?.text).toMatchObject({ color: '#112233', screen: { style: 'songName', plate: true } });
			// A style places a Text on the screen, a point one on the wall
			expect((await runTool(cx, 'run_command', { id: 'film.addText', args: { style: 'caption' } })).isError).toBe(true);
			expect((await runTool(cx, 'run_command', { id: 'film.addText', args: { place: 'screen', at: { x: 0, y: 0 } } })).isError).toBe(true);
		});

		it('should note a Text on the screen over another, and change one with updateDecor', async () => {
			// Prepare
			const { cx } = studio();
			const length = cx.project?.length ?? 0;
			await runTool(cx, 'run_command', { id: 'film.addText', args: { text: 'Merry Christmas', place: 'screen', style: 'endCard' } });

			// Act
			const over = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'film.addText', args: { text: 'Jingle', place: 'screen', in: 0, out: length } }))) as { notices?: string[] };
			const decorId = cx.project?.film.decor.find((item) => item.text?.body === 'Jingle')?.id ?? '';
			const written = await execute(cx, { type: 'updateDecor', decorId, patch: { out: 1 } });

			// Assert
			expect(over.notices).toEqual([expect.stringContaining('"Jingle" is on the screen with "Merry Christmas"')]);
			expect(written.isError).toBe(false);
			expect(cx.project?.film.decor.find((item) => item.id === decorId)?.out).toBe(1);
			// Its place is a field of its text: without `screen` it is on the wall, its words kept
			expect((await execute(cx, { type: 'updateDecor', decorId, patch: { text: { screen: null } } })).isError).toBe(false);
			expect(cx.project?.film.decor.find((item) => item.id === decorId)?.text).toMatchObject({ body: 'Jingle' });
			expect(cx.project?.film.decor.find((item) => item.id === decorId)?.text?.screen).toBeUndefined();
		});

		it('should time a Text and a shot to a Marker, showing the anchor and its seconds in get_state', async () => {
			// Prepare
			const { cx } = studio();
			expect((await execute(cx, { type: 'addMarker', marker: { id: 'drop', name: 'Drop', time: 2 } })).isError).toBe(false);

			// Act
			const added = await runTool(cx, 'run_command', { id: 'film.addText', args: { text: 'Drop', place: 'screen', in: { markerId: 'drop', offset: 0.5 } } });
			const shot = await runTool(cx, 'run_command', { id: 'camera.addShot', args: { time: { markerId: 'drop' } } });
			const missing = await runTool(cx, 'run_command', { id: 'camera.addShot', args: { time: { markerId: 'nope' } } });
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', { only: ['decorItems'] }))) as { decorItems: Record<string, unknown>[] };

			// Assert
			expect(added.isError).toBe(false);
			expect(shot.isError).toBe(false);
			expect(textOf(missing)).toContain('Marker nope does not exist');
			expect(state.decorItems[0]).toMatchObject({ in: { markerId: 'drop', offset: 0.5 }, inSeconds: 2.5 });
			expect(cx.project?.film.camera.shots[0]?.time).toEqual({ markerId: 'drop' });
			const { camera } = JSON.parse(textOf(await runTool(cx, 'get_state', { only: ['camera'] }))) as { camera: { shots: Record<string, unknown>[] } };
			expect(camera.shots[0]).toMatchObject({ time: { markerId: 'drop' }, seconds: 2 });
			// Removing the Marker leaves both where they stood, in seconds, and the reply says so
			const removed = JSON.parse(textOf(await execute(cx, { type: 'removeMarker', markerId: 'drop' }))) as { notices?: string[] };
			expect(removed.notices?.join(' ')).toContain('2 times were at a note or Marker that is gone');
			expect(cx.project?.film.decor[0]?.in).toBe(2.5);
			expect(cx.project?.film.camera.shots[0]?.time).toBe(2);
		});

		it('should make a Decor Pattern, change it and flatten it through project.execute', async () => {
			const { cx } = studio();
			const made = await execute(cx, { type: 'decorPattern', layout: 'row', sources: ['decor:star'], at: { x: 0, y: 0.1 }, count: 3 });
			expect(made.isError).toBe(false);
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { decor: { patterns: { groupId: string; items: number; pattern: { kind: string } }[] } };
			const [pattern] = state.decor.patterns;
			expect(pattern).toMatchObject({ items: 3, pattern: { kind: 'row' } });
			expect((await execute(cx, { type: 'decorPattern', groupId: pattern?.groupId, layout: 'zigzag', count: 5 })).isError).toBe(false);
			expect(cx.project?.film.decor).toHaveLength(5);
			expect(cx.project?.film.decorGroups[0]?.pattern).toMatchObject({ kind: 'zigzag', count: 5, position: { x: 0, y: 0.1 } });
			expect((await execute(cx, { type: 'flattenPattern', groupId: pattern?.groupId })).isError).toBe(false);
			expect(cx.project?.film.decorGroups[0]?.pattern).toBeUndefined();
			// A Row needs a place to start
			expect(textOf(await execute(cx, { type: 'decorPattern', layout: 'row', sources: ['decor:star'] }))).toContain('needs at');
		});

		it('should add text on the wall as a Text Decor where it is asked, readable in get_state', async () => {
			const { cx } = studio();
			const reply = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'film.addText', args: { text: 'Fin', at: { x: 0.1, y: -0.2 }, color: '#112233', out: 4 } }))) as { changed: boolean };
			expect(reply.changed).toBe(true);
			const text = cx.project?.film.decor[0];
			expect(text).toMatchObject({ source: 'text', position: { x: 0.1, y: -0.2 }, out: 4, text: { body: 'Fin', color: '#112233' } });
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { decor: { texts: { key: string; text: string }[] } };
			expect(state.decor.texts).toEqual([expect.objectContaining({ key: `decor:${text?.id ?? ''}`, text: 'Fin' })]);
		});

		it('should add a shot from its arguments, readable in get_state', async () => {
			const { cx } = studio();
			await runTool(cx, 'run_command', { id: 'camera.addShot', args: { time: 3, distance: 1.2, hold: 2 } });
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { camera: { shots: unknown[]; distance: number } };
			expect(state.camera.shots).toEqual([expect.objectContaining({ time: 3, distance: 1.2, hold: 2 })]);
			expect(state.camera.distance).toBeGreaterThan(0);
		});
	});

	describe('assets and themes', () => {
		it('should read what add_asset is not told from the manifest', async () => {
			const { cx } = studio();
			vi.spyOn(host, 'pickedFileUrl').mockReturnValue('file:///x/manifest.json');
			vi.spyOn(host, 'readFile').mockResolvedValue(Ok(new TextEncoder().encode(JSON.stringify({ label: 'Green Glass', role: 'skin', pieceType: 'marble' }))) as never);
			const added = vi.spyOn(library, 'addAsset').mockResolvedValue(Ok({ id: 'green-glass' }) as never);
			const reply = await runTool(cx, 'add_asset', { path: '/x/green' });
			expect(reply.isError).toBe(false);
			const manifest = JSON.parse(added.mock.calls[0]?.[2] as string) as Record<string, string>;
			expect(manifest).toMatchObject({ label: 'Green Glass', role: 'skin', pieceType: 'marble' });
			vi.restoreAllMocks();
		});

		it('should refuse a quality that is not an export word', async () => {
			const { cx } = studio();
			expect((await runTool(cx, 'run_command', { id: 'file.export', args: { quality: 'ultra' } })).isError).toBe(true);
		});

		it('should remove an added Pack by name, and say so when it is not added', async () => {
			const { cx } = studio();
			const removed = vi.spyOn(cx.library, 'removePack').mockResolvedValue();
			addedPacks.set([{ id: 'christmas', name: 'Christmas', version: '1.0', themes: [], items: [], builtInDecor: [] } as unknown as TPack, { id: 'starter', name: 'Starter', version: '1.0', themes: [], items: [], builtInDecor: [] } as unknown as TPack]);
			expect((await runTool(cx, 'run_command', { id: 'film.removePack', args: { name: 'christmas' } })).isError).toBe(false);
			expect(removed).toHaveBeenCalledTimes(1);
			expect(textOf(await runTool(cx, 'run_command', { id: 'film.removePack', args: { name: 'starter' } }))).toContain("can't be removed");
			expect(removed).toHaveBeenCalledTimes(1);
			expect(textOf(await runTool(cx, 'run_command', { id: 'film.removePack', args: { name: 'Nope' } }))).toContain('No Pack called Nope');
			addedPacks.set([...DEFAULT_ADDED_PACKS]);
			vi.restoreAllMocks();
		});

		it('should list the Packs, and add the bundled Pack of a theme an agent wears and say so', async () => {
			const { cx } = studio();
			const neon = BUNDLED_PACKS.find((pack) => pack.id === 'neon') as TPack;
			cx.library.$bundledPacks.set([...BUNDLED_PACKS]);
			const added = vi.spyOn(cx.library, 'addPack').mockImplementation(async () => {
				addedPacks.set([...DEFAULT_ADDED_PACKS, neon]);
				return Ok(neon);
			});
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { packs: { added: string[]; available: string[] } };
			expect(state.packs).toEqual({ added: ['Starter', 'Studio'], available: ['Neon', 'Christmas'] });
			const reply = await execute(cx, { type: 'applyTheme', theme: 'neon' });
			expect(reply.isError).toBe(false);
			expect(textOf(reply)).toContain('Neon Pack added on this Mac, since the Neon theme comes from it.');
			expect(cx.project?.film.theme.base).toBe('neon');
			expect(added).toHaveBeenCalledTimes(1);
			addedPacks.set([...DEFAULT_ADDED_PACKS]);
			vi.restoreAllMocks();
		});

		it('should add the Christmas Pack when an agent places its Decor, and say so', async () => {
			const { cx } = studio();
			const christmas = BUNDLED_PACKS.find((pack) => pack.id === 'christmas') as TPack;
			cx.library.$bundledPacks.set([...BUNDLED_PACKS]);
			const added = vi.spyOn(cx.library, 'addPack').mockImplementation(async () => {
				addedPacks.set([...DEFAULT_ADDED_PACKS, christmas]);
				return Ok(christmas);
			});
			const reply = await execute(cx, { type: 'placeDecor', source: 'decor:star', at: { x: 0.05, y: 0.3 } });
			expect(reply.isError).toBe(false);
			expect(textOf(reply)).toContain('Christmas Pack added on this Mac, since the Star comes from it.');
			expect(cx.project?.film.decor.map((decor) => decor.source)).toContain('decor:star');
			expect(added).toHaveBeenCalledTimes(1);
			addedPacks.set([...DEFAULT_ADDED_PACKS]);
			vi.restoreAllMocks();
		});

		it('should find the bundled Packs a theme or skin needs, each once, and none this Mac has', () => {
			const isAdded = (packId: string): boolean => packId === 'studio';
			const needed = packsToAdd(
				[
					{ type: 'applySkin', assetId: 'rail:glow', pieceType: 'rail' },
					{ type: 'updateFilm', film: { theme: { base: 'neon', parts: { platform: { skin: 'platform:gold' } } } } },
					{ type: 'updatePiece', pieceId: 'p', patch: { skin: { assetId: 'platform:pegboard' } } }
				] as unknown as { type: string }[],
				isAdded
			);
			expect(needed.map(({ origin, label }) => [origin.packId, label])).toEqual([['neon', 'the Glow Rail skin']]);
			expect(packsToAdd([{ type: 'applyTheme', theme: 'studio' } as { type: string }], () => false).map(({ origin }) => origin.packId)).toEqual(['studio']);
		});

		it("should add the Christmas Pack for its own skins and for Decor placed from it, and none for Starter's Decor", () => {
			const isAdded = (packId: string): boolean => packId === 'studio';
			const needs = (commands: unknown[]): string[][] => packsToAdd(commands as { type: string }[], isAdded).map(({ origin, label }) => [origin.packId, label]);
			expect(needs([{ type: 'applySkin', assetId: 'platform:gift', pieceType: 'platform' }])).toEqual([['christmas', 'the Gift skin']]);
			expect(needs([{ type: 'updateMarble', marbleId: 'm', patch: { skin: { assetId: 'marble:glass-green' } } }])).toEqual([['christmas', 'the Green Glass skin']]);
			expect(needs([{ type: 'placeDecor', source: 'decor:star', at: { x: 0, y: 0 } }])).toEqual([['christmas', 'the Star']]);
			expect(needs([{ type: 'decorPattern', layout: 'scatter', sources: ['decor:sphere', 'decor:bauble-red'] }])).toEqual([['christmas', 'the Red Bauble']]);
			expect(needs([{ type: 'updateFilm', film: { decor: [{ source: 'decor:gift-box' }] } }])).toEqual([['christmas', 'the Gift Box']]);
			expect(needs([{ type: 'placeDecor', source: 'decor:sphere', at: { x: 0, y: 0 } }])).toEqual([]);
			expect(packsToAdd([{ type: 'placeDecor', source: 'decor:star', at: { x: 0, y: 0 } } as { type: string }], () => true)).toEqual([]);
		});
	});

	it('should wait for a person mid-gesture, then say busy', async () => {
		const { cx } = studio();
		cx.mcp.isPointerDown = true;
		expect(busyReason(cx)).toContain('middle of a drag');
		const pending = runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'updateProject', patch: { length: 9 } }] } });
		const reply = await pending;
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('middle of a drag');
		expect(cx.project?.length).not.toBe(9);

		const later = runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'updateProject', patch: { length: 9 } }] } });
		await new Promise((resolve) => setTimeout(resolve, 100));
		cx.mcp.isPointerDown = false;
		expect((await later).isError).toBe(false);
		expect(cx.project?.length).toBe(9);
	});

	// Songs, playback, references and export are run_command ids since the tools went from ten to six
	it('should check play.range, file.importMidi and file.export arguments', async () => {
		const { cx } = studio();
		expect((await runTool(cx, 'run_command', { id: 'play.range', args: { from: 2, to: 1 } })).isError).toBe(true);
		const noPath = await runTool(cx, 'run_command', { id: 'file.importMidi' });
		expect(noPath.isError).toBe(true);
		expect(textOf(noPath)).toContain('args.path');
		expect((await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: 'relative.mid' } })).isError).toBe(true);
		expect(textOf(await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/notes.txt' } }))).toContain("isn't a song");
		const noQuality = await runTool(cx, 'run_command', { id: 'file.export' });
		expect(noQuality.isError).toBe(true);
		expect(textOf(noQuality)).toContain('export.status');
		expect(JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'export.status' })))).toMatchObject({ running: false, phase: 'idle' });
		expect((await runTool(cx, 'add_song', { path: '/x/song.mid' })).isError).toBe(true);
	});

	describe('exporting a stretch and following it', () => {
		it('should refuse a stretch outside the film before anything starts', async () => {
			const { cx } = studio();
			const start = vi.spyOn(cx.filmExport, 'start').mockResolvedValue();
			const length = cx.project?.length ?? 0;
			const past = await runTool(cx, 'run_command', { id: 'file.export', args: { quality: 'final', from: 1, to: length + 5 } });
			expect(past.isError).toBe(true);
			expect(textOf(past)).toContain("past the film's end");
			const backward = await runTool(cx, 'run_command', { id: 'file.export', args: { quality: 'final', from: 2, to: 1 } });
			expect(textOf(backward)).toContain('must come after');
			expect(start).not.toHaveBeenCalled();
		});

		it('should start a stretch named for it, and answer with the estimate it starts with', async () => {
			const { cx } = studio();
			vi.spyOn(cx.filmExport, 'filmDuration').mockReturnValue(30);
			vi.spyOn(cx.filmExport, 'start').mockImplementation(async () => {
				cx.filmExport.$job.set({ ...cx.filmExport.$job.get(), phase: 'rendering', startedAt: Date.now(), frame: 0, frames: 120, preset: 'final', range: cx.filmExport.$settings.get().range, estimateSeconds: 1500, estimateBasis: 'scene' });
			});
			const reply = runTool(cx, 'run_command', { id: 'file.export', args: { quality: 'final', from: 12, to: 16 } });
			await vi.advanceTimersByTimeAsync(16_000);
			const answer = JSON.parse(textOf(await reply)) as Record<string, unknown>;
			expect(cx.filmExport.$settings.get()).toMatchObject({ preset: 'final', range: { from: 12, to: 16 }, fileName: 'Song 12-16s.mp4', chosenPath: null });
			expect(answer).toMatchObject({ running: true, quality: 'final', from: 12, to: 16, frame: 0, frames: 120, estimate: { seconds: 1500, words: 'About 25 minutes' } });
			expect(answer['note']).toContain('export.status');
			const again = await runTool(cx, 'run_command', { id: 'file.export', args: { quality: 'draft' } });
			expect(textOf(again)).toContain('exporting already');
		});

		it('should tell the time left from the render pace once its first frames are done', () => {
			const { cx } = studio();
			const startedAt = Date.now() - 100_000;
			cx.filmExport.$job.set({ ...cx.filmExport.$job.get(), phase: 'rendering', startedAt, frame: 1, frames: 101, msPerFrame: 50_000, preset: 'final', estimateSeconds: 600, estimateBasis: 'measured' });
			expect(exportStatus(cx)).toMatchObject({ running: true, frame: 1, frames: 101, elapsedSeconds: 100, leftSeconds: 500, leftFrom: 'the estimate' });
			cx.filmExport.$job.set({ ...cx.filmExport.$job.get(), frame: 51, msPerFrame: 2000 });
			expect(exportStatus(cx)).toMatchObject({ leftSeconds: 105, left: 'About 2 minutes', leftFrom: "this render's pace" });
		});
	});

	describe('preview_clip', () => {
		it('should check its arguments and the stretch before Blender renders anything', async () => {
			const { cx } = studio();
			const render = vi.spyOn(cx.film, 'renderClip');
			vi.spyOn(cx.filmExport, 'filmDuration').mockReturnValue(10);
			expect(textOf(await runTool(cx, 'preview_clip', { from: 1 }))).toContain("don't fit");
			expect((await runTool(cx, 'preview_clip', { from: 1, to: 2, fps: 60 })).isError).toBe(true);
			expect(textOf(await runTool(cx, 'preview_clip', { from: 1, to: 12 }))).toContain("past the film's end");
			expect(textOf(await runTool(cx, 'preview_clip', { from: 3, to: 3.05 }))).toContain('shorter than');
			expect(render).not.toHaveBeenCalled();
		});

		it('should answer with the contact sheet as an image, the movie and what was lowered', async () => {
			const { cx } = studio();
			vi.spyOn(cx.filmExport, 'filmDuration').mockReturnValue(10);
			const render = vi.spyOn(cx.film, 'renderClip').mockResolvedValue(Ok({ sheetPath: '/tmp/Song.marble/agent/clips/Clip 1-2s.jpg', moviePath: null, times: [1, 1.5, 2], missing: 0, fps: 2, isLowered: true }));
			const reply = await runTool(cx, 'preview_clip', { from: 1, to: 2, fps: 30 });
			expect(render).toHaveBeenCalledWith({ from: 1, to: 2 }, 30);
			expect(reply.content[0]).toEqual({ type: 'imagePath', path: '/tmp/Song.marble/agent/clips/Clip 1-2s.jpg' });
			const words = JSON.parse((reply.content[1] as { text: string }).text) as { frames: number; movie: null; notes: string[] };
			expect(words).toMatchObject({ frames: 3, fps: 2, movie: null });
			expect(words.notes.join(' ')).toContain('fps lowered to 2');
			expect(words.notes.join(' ')).toContain('FFmpeg');
		});
	});

	it('should list track Patterns with their kind, marble, notes and pieces in get_state', async () => {
		const { cx, marbleId, hitId } = studio();
		const project = cx.project ?? createProject({ title: 'None' });
		const bar: TPiece = { id: 'bar', name: 'Platform 1', type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId, hitId, contactAt: 0.5 } };
		cx.$history.set(createHistory({ ...project, track: { pieces: [bar], groups: [{ id: 'g', name: 'Zigzag 1', marbleId, pieceIds: ['bar'], pattern: { kind: 'zigzag', hitIds: [hitId], width: 0.1, bounce: 0.5 } }] } }));
		const { layers } = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { layers: { groups: unknown[] } };
		expect(layers.groups).toEqual([{ groupId: 'g', name: 'Zigzag 1', kind: 'zigzag', marbleId, hitIds: [hitId], from: 1, to: 1, pieceIds: ['bar'] }]);
	});

	it('should say why an import brought in nothing', async () => {
		const { cx } = studio();
		const unread = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/song.mid' } });
		expect(unread.isError).toBe(true);
		expect(textOf(unread)).toContain("can't read /x/song.mid");
		cx.$path.set(null);
		const unpacked = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/song.mid' } });
		expect(unpacked.isError).toBe(true);
		expect(textOf(unpacked)).toContain('no package');
		expect(cx.project?.revision).toBe(0);
	});

	describe('MIDI parts', () => {
		/** A studio with no notes yet whose host reads Jingle Bells, Melody and Bass, from the fixtures */
		function importing(): StudioCx {
			const { cx } = studio();
			cx.$history.set(createHistory(createProject({ title: 'Song' })));
			const bytes = readFileSync(new URL('../../../fixtures/jingle-bells.mid', import.meta.url));
			vi.spyOn(host, 'pickedFileUrl').mockReturnValue('file:///x/jingle-bells.mid');
			vi.spyOn(host, 'readFile').mockResolvedValue(Ok(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
			vi.spyOn(host, 'importSource').mockResolvedValue(Ok('audio/jingle-bells.mid'));
			return cx;
		}

		afterEach(() => {
			vi.restoreAllMocks();
		});

		it('should give each part args.parts names a marble of its own, as checking it on the import sheet does', async () => {
			// Prepare
			const cx = importing();

			// Act
			const reply = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/jingle-bells.mid', parts: ['melody', 'Bass'] } });

			// Assert
			expect(reply.isError).toBe(false);
			expect(cx.project?.marbles.map((marble) => [marble.name, marble.hits.length])).toEqual([['Melody', 51], ['Bass', 64]]);
			expect(JSON.parse(textOf(reply))).toMatchObject({ changed: true, parts: [{ name: 'Melody', notes: 51, as: 'marble' }, { name: 'Bass', notes: 64, as: 'marble' }] });
			expect(textOf(reply)).not.toContain('partsNote');
		});

		it('should say which parts play as Backing and how to give them a marble', async () => {
			const cx = importing();
			const reply = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/jingle-bells.mid' } }))) as { parts: unknown[]; partsNote: string };
			expect(cx.project?.marbles.map((marble) => marble.name)).toEqual(['Melody']);
			expect(reply.parts).toEqual([{ name: 'Melody', notes: 51, as: 'marble' }, { name: 'Bass', notes: 64, as: 'backing' }]);
			expect(reply.partsNote).toContain("args.parts: ['Melody', 'Bass']");
		});

		it('should refuse a part the file does not have, naming the ones it has, and import nothing', async () => {
			const cx = importing();
			const reply = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/jingle-bells.mid', parts: ['Drums'] } });
			expect(reply.isError).toBe(true);
			expect(textOf(reply)).toContain('no part called Drums. Its parts are Melody (51 notes), Bass (64 notes)');
			expect(cx.project?.songs).toEqual([]);
			expect(cx.sources.$midiImport.get()).toBeNull();
			// A recording comes in whole; its parts come from Split into Parts on the song
			expect(textOf(await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/take.wav', parts: ['Melody'] } }))).toContain('args.parts is for a MIDI file');
		});

		it('should import into a project of its own with newProject, and say when a song joins others', async () => {
			// Prepare: a project with a song already
			const cx = importing();
			await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/jingle-bells.mid' } });
			const first = cx.project;
			const temporary = vi.spyOn(host, 'createTemporaryProject').mockResolvedValue(Ok({ path: '/tmp/Unsaved/jingle-bells.marble' }) as never);

			// Act
			const beside = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/jingle-bells.mid' } }))) as { notices: string[] };
			const own = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/x/jingle-bells.mid', newProject: true } });

			// Assert
			expect(beside.notices[0]).toContain('beside its other songs. For a project of its own, import with args.newProject: true');
			expect(own.isError).toBe(false);
			expect(temporary).toHaveBeenCalled();
			expect(cx.project?.id).not.toBe(first?.id);
			expect(cx.project?.songs).toHaveLength(1);
			expect(JSON.parse(textOf(own))).toMatchObject({ newProject: 'jingle-bells' });
		});
	});

	describe('files', () => {
		it('should refuse file.save without a path on a project never saved, rather than ask the person', async () => {
			const { cx } = studio();
			cx.$isTemporary.set(true);
			const save = vi.spyOn(cx, 'save');
			const reply = await runTool(cx, 'run_command', { id: 'file.save' });
			expect(reply.isError).toBe(true);
			expect(textOf(reply)).toContain('has never been saved, so file.save needs args.path');
			expect(save).not.toHaveBeenCalled();
		});

		it('should close a project with unsaved changes only with discard', async () => {
			// Prepare: an unsaved project with a change
			const { cx } = studio();
			cx.$isTemporary.set(true);
			cx.execute([{ type: 'updateProject', patch: { title: 'Changed' } }]);
			vi.spyOn(cx.film, 'close').mockResolvedValue(undefined);
			vi.spyOn(host, 'discardTemporaryProject').mockImplementation(() => undefined);

			// Act
			const kept = await runTool(cx, 'run_command', { id: 'file.close' });
			const keptOpen = cx.project != null;
			const dropped = await runTool(cx, 'run_command', { id: 'file.close', args: { discard: true } });

			// Assert
			expect(kept.isError).toBe(true);
			expect(textOf(kept)).toContain('discard: true');
			expect(keptOpen).toBe(true);
			expect(dropped.isError).toBe(false);
			expect(cx.project).toBeNull();
			vi.restoreAllMocks();
		});
	});

	it('should list the agents\' own commands with what they take', async () => {
		const { cx } = studio();
		const { commands } = JSON.parse(textOf(await runTool(cx, 'list_commands', {}))) as { commands: { id: string; title: string; canRun?: boolean; needs?: string }[] };
		expect(commands.find((command) => command.id === 'play.range')?.title).toContain('args.from');
		expect(commands.find((command) => command.id === 'agent.setReferences')?.title).toContain('args.paths');
		expect(commands.find((command) => command.id === 'file.importMidi')).toMatchObject({ canRun: true, needs: expect.stringContaining('args.path') });
		expect(commands.find((command) => command.id === 'file.export')?.needs).toContain('args.quality');
		expect(commands.find((command) => command.id === 'project.execute')?.canRun).toBe(true);
		// A fresh Mac has the Studio Pack to remove; with the Starter Pack alone there is nothing
		expect(commands.find((command) => command.id === 'film.removePack')?.canRun).toBe(true);
		expect(commands.filter((command) => command.canRun == null)).toEqual([]);
		addedPacks.set(DEFAULT_ADDED_PACKS.filter((pack) => pack.id === 'starter'));
		const alone = JSON.parse(textOf(await runTool(cx, 'list_commands', {}))) as { commands: { id: string; canRun?: boolean }[] };
		expect(alone.commands.find((command) => command.id === 'film.removePack')).toMatchObject({ canRun: false, why: expect.stringContaining('Starter Pack') });
		addedPacks.set([...DEFAULT_ADDED_PACKS]);
	});

	it("should have every marble field the guides name in get_state's marbles", async () => {
		const { cx } = studio();
		const folder = new URL('../../../src-tauri/src/modules/mcp/guides/', import.meta.url);
		const named = readdirSync(folder).flatMap((name) => [...readFileSync(new URL(name, folder), 'utf8').matchAll(/get_state\.marbles\[\]\.(\w+)/g)].flatMap((match) => (match[1] != null ? [match[1]] : [])));
		const { marbles } = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { marbles: Record<string, unknown>[] };
		expect(named).toContain('labelColor');
		expect(named.filter((field) => !(field in (marbles[0] ?? {})))).toEqual([]);
	});

	it('should say why a project has no agent folder', async () => {
		const { cx } = studio();
		cx.$path.set(null);
		const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { agentFolder: string | null; agentFolderNote?: string };
		expect(state).toMatchObject({ agentFolder: null, agentFolderNote: expect.stringContaining('file.save') });
	});

	it('should stop play.range at its end', async () => {
		const { cx } = studio();
		await runTool(cx, 'run_command', { id: 'play.range', args: { from: 1, to: 2 } });
		expect(cx.$playing.get()).toBe(true);
		expect(cx.$playhead.get()).toBe(1);
		cx.$playhead.set(2.1);
		expect(cx.$playing.get()).toBe(false);
	});

	it("should answer a dry run's refusal with offers, an empty list when nothing near fits", async () => {
		// Prepare
		const { cx, marbleId, hitId } = studio();
		const refusal = { marbleId, hitId, words: "Zigzag doesn't fit at Note 1 of Marble 1. Nothing changed." };
		const answer = { commands: [], groupId: null, name: 'Zigzag', problems: [], verdicts: [], blocking: [], later: [], laterLateHits: 0, otherMarbleTouches: [], notes: [], refusal, ending: null, offers: [], movedAfter: 0, measures: null, pieces: [] };
		(cx.patterns as unknown as { client: unknown }).client = { run: () => Promise.resolve(answer), cancel: () => undefined, dispose: () => undefined };

		// Act
		const reply = await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'applyPattern', marbleId, from: 1, to: 1, kind: 'zigzag', dryRun: true }] } });

		// Assert
		expect(JSON.parse(textOf(reply))).toMatchObject({ changed: false, dryRun: true, fits: false, refusal, offers: [] });
	});

	it('should answer a landed Pattern as success when a later Group only sits off its column', async () => {
		// Prepare
		const { cx, marbleId, hitId } = studio();
		const offColumn = { hitId, words: 'The 0.25 s hop needs more than 40° of tilt at Width 10 cm.' };
		const group = { id: 'group-rail', name: 'Curved Rail', marbleId, pieceIds: [], pattern: { kind: 'longRail', hitIds: [hitId], width: 0.1, bounce: 0.5 } };
		const answer = { commands: [{ type: 'addGroup', group }], groupId: group.id, name: group.name, problems: [], verdicts: [], blocking: [], later: [{ groupId: 'group-zigzag', name: 'Zigzag 5', problems: [offColumn], blocking: [] }], laterLateHits: 0, otherMarbleTouches: [], notes: [], refusal: null, ending: null, offers: [], movedAfter: 0, measures: null, pieces: [] };
		(cx.patterns as unknown as { client: unknown }).client = { run: () => Promise.resolve(answer), cancel: () => undefined, dispose: () => undefined };

		// Act
		const reply = await runTool(cx, 'run_command', { id: 'project.execute', args: { commands: [{ type: 'applyPattern', marbleId, from: 1, to: 1, kind: 'longRail' }] } });
		const body = JSON.parse(textOf(reply)) as { changed: boolean; errors?: string[]; notes?: string[] };

		// Assert
		expect(reply.isError).toBe(false);
		expect(body.changed).toBe(true);
		expect(body.errors).toBeUndefined();
		expect(body.notes).toEqual([`Zigzag 5: ${offColumn.words}`]);
	});

	describe('updates that name part of a value', () => {
		it("should change only the params, place and build fields an update names, and delete one with null", async () => {
			// Prepare: a Bowl-like piece with several params, and a platform tied to the hit
			const { cx, marbleId, hitId } = studio();
			const bowl = { id: 'bowl', name: 'Bowl', type: 'bowl', params: { size: 0.2, radius: 0.05, mirror: 1 }, angle: 0, place: { kind: 'free', position: { x: 0, y: -2 } } } as TPiece;
			const platform = { id: 'tied', name: 'Platform', type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId, hitId, contactAt: 0.5 } } as TPiece;
			await execute(cx, { type: 'addPiece', piece: bowl }, { type: 'addPiece', piece: platform });

			// Act
			await execute(cx, { type: 'updatePiece', pieceId: 'bowl', patch: { params: { size: 0.3, mirror: null } } }, { type: 'updatePiece', pieceId: 'tied', patch: { place: { contactAt: 0.3 } } }, { type: 'updateMarble', marbleId, patch: { build: { lookAhead: 4 } } });
			await execute(cx, { type: 'updateMarble', marbleId, patch: { build: { variety: 2 } } });

			// Assert
			const pieces = cx.project?.track.pieces;
			expect(pieces?.find((piece) => piece.id === 'bowl')?.params).toEqual({ size: 0.3, radius: 0.05 });
			expect(pieces?.find((piece) => piece.id === 'tied')?.place).toEqual({ kind: 'plays', marbleId, hitId, contactAt: 0.3 });
			expect(marbleOf(cx).build).toEqual({ lookAhead: 4, variety: 2 });
		});

		it("should dress a Group with applySkin naming the Group: one entry its pieces wear, with Fit", async () => {
			const { cx, marbleId, hitId } = studio();
			const platform = { id: 'tied', name: 'Platform', type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId, hitId, contactAt: 0.5 } } as TPiece;
			await execute(cx, { type: 'addPiece', piece: platform }, { type: 'addGroup', group: { id: 'zigzag-1', name: 'Zigzag', pieceIds: ['tied'] } });
			const reply = await execute(cx, { type: 'applySkin', assetId: 'platform:copper', ids: ['zigzag-1'], fit: 'keep' });
			expect(reply.isError).toBe(false);
			expect(cx.project?.film.skins).toEqual([{ target: { kind: 'group', id: 'zigzag-1' }, skin: { assetId: 'platform:copper', fit: 'keep' } }]);
			expect(skinOf(cx.project!, cx.project!.track.pieces[0]!)?.assetId).toBe('platform:copper');
			const state = JSON.parse(textOf(await runTool(cx, 'get_state', { only: ['layers', 'skins'] }))) as { layers: { groups: { skin?: string }[]; pieces: { skin?: string }[] }; skins: unknown[] };
			expect(state.layers.groups[0]?.skin).toBe('platform:copper');
			expect(state.layers.pieces[0]?.skin).toBe('platform:copper');
			expect(state.skins).toHaveLength(1);
			// A Group's skin is for its pieces' kind
			expect((await execute(cx, { type: 'applySkin', assetId: 'rail:candy', ids: ['zigzag-1'] })).isError).toBe(true);
		});

		it('should say where a field goes and show its own shape, not the command\'s first example', async () => {
			const { cx, marbleId } = studio();
			const wall = textOf(await execute(cx, { type: 'updateFilm', wall: { color: '#ffffff' } }));
			expect(wall).toContain('wall goes inside film');
			expect(wall).toContain("film: { wall: { color: '#f6e3b8'");
			expect(wall).not.toContain('undefined is not');
			const skin = textOf(await execute(cx, { type: 'updateMarble', marbleId, patch: { skin: 'marble:glass' } }));
			expect(skin).toContain('unknown field skin');
			expect(skin).toContain("{ type: 'setSkin', target: { kind: 'marble', id }, skin: { assetId: 'marble:glass'");
			expect(skin).not.toContain("name: 'Melody'");
			expect(textOf(await execute(cx, { type: 'updateMarble', marbleId, level: -6 }))).toContain('level goes inside patch');
		});
	});

	describe('removeHits over a range', () => {
		it('should remove the notes from one time to another with their platforms, and say how many', async () => {
			// Prepare: notes at 1, 2, 3 and 4 s, the one at 2 s with a platform
			const { cx, marbleId, hitId } = studio();
			await execute(cx, { type: 'upsertHits', marbleId, hits: [{ id: 'h2', time: 2 }, { id: 'h3', time: 3 }, { id: 'h4', time: 4 }] }, { type: 'addPiece', piece: { id: 'p2', name: 'Platform', type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId, hitId: 'h2', contactAt: 0.5 } } });

			// Act: from 2 s up to 4 s, which keeps the note on 4 s
			const reply = JSON.parse(textOf(await execute(cx, { type: 'removeHits', marbleId, from: 2, to: 4 }))) as { notices: string[] };

			// Assert
			expect(marbleOf(cx).hits.map((hit) => hit.id)).toEqual([hitId, 'h4']);
			expect(cx.project?.track.pieces).toEqual([]);
			expect(reply.notices[0]).toMatch(/^Removed 2 of .+'s notes from 0:02.* to 0:04/);
			expect(textOf(await execute(cx, { type: 'removeHits', marbleId, hitIds: [hitId], from: 1 }))).toContain('not both');
			await execute(cx, { type: 'removeHits', marbleId, from: 3 });
			expect(marbleOf(cx).hits.map((hit) => hit.id)).toEqual([hitId]);
		});
	});

	describe('Decor by ID', () => {
		it('should add an item without a name, change one field of it and remove it, each by its ID', async () => {
			const { cx } = studio();
			const added = await execute(cx, { type: 'addDecor', decor: { id: 'vine-lit', source: 'decor:star', position: { x: 0.1, y: 0.2 }, in: 4 } });
			expect(added.isError).toBe(false);
			expect(cx.project?.film.decor[0]).toMatchObject({ id: 'vine-lit', name: 'Star', position: { x: 0.1, y: 0.2 }, scale: 1, rotation: 0, in: 4 });

			await execute(cx, { type: 'updateDecor', decorId: 'vine-lit', patch: { position: { y: 0.5 }, in: null, scale: 2 } });
			expect(cx.project?.film.decor[0]).toMatchObject({ position: { x: 0.1, y: 0.5 }, scale: 2 });
			expect(cx.project?.film.decor[0]?.in).toBeUndefined();

			// add with the same ID replaces it in place, keeping its name
			await execute(cx, { type: 'addDecor', decor: { id: 'vine-lit', source: 'decor:star', position: { x: 0, y: 0 } } });
			expect(cx.project?.film.decor).toHaveLength(1);
			expect(cx.project?.film.decor[0]).toMatchObject({ name: 'Star', scale: 1 });

			expect(textOf(await execute(cx, { type: 'updateDecor', decorId: 'nope', patch: { scale: 2 } }))).toContain('There is no Decor item nope');
			expect(textOf(await execute(cx, { type: 'addDecor', decor: { id: 'vine.lit', source: 'decor:star', position: { x: 0, y: 0 } } }))).toContain('no dots');
			await execute(cx, { type: 'removeDecor', decorIds: ['vine-lit'] });
			expect(cx.project?.film.decor).toEqual([]);
		});

		it('should name a Decor item updateFilm writes without one', async () => {
			const { cx } = studio();
			await execute(cx, { type: 'updateFilm', film: { decor: [{ id: 'd1', source: 'decor:star', position: { x: 0, y: 0 }, scale: 1, rotation: 0 }] } });
			expect(cx.project?.film.decor[0]?.name).toBe('Star');
		});
	});

	it('should say how to open a song later in it when it can not move as early as asked', async () => {
		// Prepare: a song at 0.5 s whose Backing note at 0.6 s would come before 0 a second earlier
		const { cx } = studio();
		cx.execute([{ type: 'addSong', song: { id: 'song-1', name: 'tune.mid', kind: 'midi', path: 'audio/tune.mid', start: 0.5, backing: [{ id: 'b1', time: 0.6, pitch: 40 }] } }]);

		// Act
		const refusal = await execute(cx, { type: 'moveSong', songId: 'song-1', start: -0.5 });

		// Assert
		expect(refusal.isError).toBe(true);
		expect(textOf(refusal)).toContain("trim its start: { type: 'trimSong', songId: 'song-1', start: 1.1, end: null }");
	});

	it('should add, rename, move and remove a Marker, each one Undo step, and list Markers in get_state', async () => {
		// Prepare
		const { cx } = studio();
		const markers = async (): Promise<unknown> => (JSON.parse(textOf(await runTool(cx, 'get_state', { only: ['markers'] }))) as Record<string, unknown>)['markers'];

		// Act
		await execute(cx, { type: 'addMarker', marker: { id: 'drop', name: 'Drop', time: 2 } }, { type: 'addMarker', marker: { id: 'intro', name: 'Intro', time: 0.5 } });
		await execute(cx, { type: 'updateMarker', markerId: 'drop', patch: { name: 'Chorus', time: 3 } });
		const listed = await markers();
		await execute(cx, { type: 'removeMarker', markerId: 'intro' });

		// Assert
		expect(listed).toEqual([
			{ id: 'intro', name: 'Intro', time: 0.5 },
			{ id: 'drop', name: 'Chorus', time: 3 }
		]);
		expect(await markers()).toEqual([{ id: 'drop', name: 'Chorus', time: 3 }]);
		expect((await execute(cx, { type: 'removeMarker', markerId: 'intro' })).isError).toBe(true);
		cx.undo();
		expect(cx.project?.markers.map((marker) => marker.id)).toEqual(['intro', 'drop']);
	});

	describe('get_state in parts', () => {
		it('should answer with only the sections named, and page the notes by time and row', async () => {
			// Prepare: notes at 1 to 4 s, a platform on the one at 2 s and a Decor item
			const { cx, marbleId, hitId } = studio();
			await execute(cx, { type: 'upsertHits', marbleId, hits: [{ id: 'h2', time: 2 }, { id: 'h3', time: 3 }, { id: 'h4', time: 4 }] }, { type: 'addPiece', piece: { id: 'p2', name: 'Platform', type: 'platform', params: { length: 0.09 }, angle: 0.1, place: { kind: 'plays', marbleId, hitId: 'h2', contactAt: 0.5 } } }, { type: 'addDecor', decor: { id: 'star-1', source: 'decor:star', position: { x: 0.2, y: 0.3 } } });

			// Act
			const state = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => JSON.parse(textOf(await runTool(cx, 'get_state', args))) as Record<string, unknown>;
			const build = await state({ only: ['lastBuild', 'problems'] });
			const paged = await state({ only: ['marbles'], from: 2, offset: 1, limit: 1 });
			const pieces = await state({ only: ['pieces', 'decorItems'], from: 1.5, to: 2.5 });

			// Assert
			expect(Object.keys(build).sort()).toEqual(['hits', 'isCurrent', 'lastBuild', 'problems', 'tips']);
			expect(build['lastBuild']).toBeNull();
			const [marble] = paged['marbles'] as { hitList: unknown[][]; hitListPage: unknown; hits: number }[];
			expect(marble?.hitList.map((row) => row[0])).toEqual(['h3']);
			expect(marble?.hitListPage).toEqual({ offset: 1, shown: 1, of: 3 });
			expect(marble?.hits).toBe(4);
			expect(pieces['pieces']).toEqual([{ id: 'p2', name: 'Platform', type: 'platform', place: 'plays', angle: 0.1, length: 0.09, marbleId, hitId: 'h2', time: 2 }]);
			expect(pieces['decorItems']).toEqual([{ id: 'star-1', name: 'Star', source: 'decor:star', x: 0.2, y: 0.3, scale: 1, rotation: 0 }]);
			expect(hitId).toBe('hit1');
			const unknown = await runTool(cx, 'get_state', { only: ['everything'] });
			expect(unknown.isError).toBe(true);
			expect(textOf(unknown)).toContain('only takes problems, build, songs, film');
			// Without only, as ever, and without pieces or decorItems
			const whole = await state({});
			expect(whole['layers']).toBeDefined();
			expect(whole['pieces']).toBeUndefined();
		});
	});

	describe('build.status', () => {
		function building(): ReturnType<typeof studio> & { finish: () => void; buildTrack: ReturnType<typeof vi.fn> } {
			const made = studio();
			let finish: () => void = () => undefined;
			const $building = createState<unknown>(null);
			const buildTrack = vi.fn(() => {
				$building.set({ done: 3, total: 40, at: 2.5, fraction: 0.08, restarts: 0 });
				return new Promise<null>((resolve) => (finish = () => {
					$building.set(null);
					resolve(null);
				}));
			});
			const assist = { $building, $lastBuild: createState({ message: 'Built the track' }), buildTrack, hasOpenHits: true, get isBuilding() { return $building.get() != null; }, isAnswering: false };
			Object.assign(made.cx, { assist });
			made.cx.$trackCx.set({} as never);
			made.cx.$workspace.set('track');
			return { ...made, finish: () => finish(), buildTrack };
		}

		it('should say how a build goes, and answer build.track before the MCP call runs out while it keeps building', async () => {
			// Prepare
			const { cx, finish } = building();

			// Act: a build that takes longer than 4 minutes
			const call = runTool(cx, 'run_command', { id: 'build.track' });
			await vi.advanceTimersByTimeAsync(1000);
			const running = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.status' }))) as Record<string, unknown>;
			await vi.advanceTimersByTimeAsync(240_000);
			const early = JSON.parse(textOf(await call)) as Record<string, unknown>;
			finish();
			await vi.advanceTimersByTimeAsync(1000);
			const ended = JSON.parse(textOf(await runTool(cx, 'run_command', { id: 'build.status' }))) as Record<string, unknown>;

			// Assert
			expect(running).toEqual({ running: true, done: 3, total: 40, at: 2.5, fraction: 0.08 });
			expect(early).toMatchObject({ running: true, done: 3, total: 40 });
			expect(early['note']).toContain('poll build.status');
			expect(ended).toMatchObject({ running: false, lastBuild: { message: 'Built the track' } });
			expect(ended['hits']).toBeTypeOf('string');
		});

		it('should answer build.track when the build ends in time, as before', async () => {
			const { cx, finish, buildTrack } = building();
			const call = runTool(cx, 'run_command', { id: 'build.track', args: { gapPiece: 'rail' } });
			await vi.advanceTimersByTimeAsync(1000);
			finish();
			const reply = JSON.parse(textOf(await call)) as Record<string, unknown>;
			expect(buildTrack).toHaveBeenCalledWith(undefined, 'rail');
			expect(reply['running']).toBeUndefined();
			expect(reply['changed']).toBe(false);
		});
	});

	it('should give every command an example whose fields the command takes', () => {
		for (const [type, example] of Object.entries(AGENT_COMMAND_EXAMPLES)) {
			const shape = commandShape(type);
			const named = [...example.replace(/'[^']*'/g, "''").matchAll(/(\w+):/g)].map((match) => match[1] ?? '');
			expect(named.filter((field) => !shape.has(field)), `${type}: ${example}`).toEqual([]);
		}
	});
});

/** Every field name a command's shape takes, at any depth */
function commandShape(type: string): Set<string> {
	const names = new Set<string>();
	const walk = (schema: unknown): void => {
		const def = (schema as { def?: Record<string, unknown> }).def;
		if (def == null) return;
		const shape = def['shape'] as Record<string, unknown> | undefined;
		if (shape != null) for (const [name, field] of Object.entries(shape)) {
			names.add(name);
			walk(field);
		}
		for (const key of ['innerType', 'element', 'valueType', 'in', 'out']) if (def[key] != null) walk(def[key]);
		for (const option of (def['options'] as unknown[] | undefined) ?? []) walk(option);
	};
	walk(SAgentCommand.options.find((option) => (option.shape.type as { value: string }).value === type));
	return names;
}

describe('expandCommands function', () => {
	it('should place a free piece with its parameters, and pass project commands through', () => {
		const { project } = projectWithHit();
		const [isOk, , expanded] = expandCommands(project, null, [], [{ type: 'placePiece', pieceType: 'platform', position: { x: 1, y: 2 }, angle: 0.5, params: { length: 0.1 }, name: 'Top' }, { type: 'updateProject', patch: { length: 3 } }]);
		expect(isOk).toBe(true);
		const placed = expanded?.commands[0];
		expect(placed?.type === 'addPiece' && placed.piece.place).toEqual({ kind: 'free', position: { x: 1, y: 2 } });
		expect(placed?.type === 'addPiece' && placed.piece.angle).toBe(0.5);
		expect(placed?.type === 'addPiece' && placed.piece.params['length']).toBe(0.1);
		expect(placed?.type === 'addPiece' && placed.piece.name).toBe('Top');
		expect(expanded?.commands[1]).toEqual({ type: 'updateProject', patch: { length: 3 } });
		expect(expanded?.summary).toBeNull();
	});

	it('should name a uniform batch for its Undo step', () => {
		const { project } = projectWithHit();
		const [, , expanded] = expandCommands(project, null, [], [{ type: 'placePiece', pieceType: 'rail', position: { x: 0, y: 0 }, path: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }]);
		expect(expanded?.summary).toBe('Place Rail');
	});

	it("should answer in words that a live Pattern's piece doesn't edit, and free it with flattenPattern", () => {
		const base = createProject({ id: 'p', title: 'P' });
		const bar: TPiece = { id: 'bar', name: 'Bar', type: 'platform', params: { depth: 0.09 }, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } };
		const project: TProject = { ...base, track: { pieces: [...base.track.pieces, bar], groups: [{ id: 'g', name: 'Zigzag', marbleId: base.marbles[0]?.id ?? '', pieceIds: ['bar'], pattern: { kind: 'zigzag', hitIds: [], width: 0.14, bounce: 0.5 } }] } };
		const moved: TPiece = { ...bar, place: { kind: 'free', position: { x: 1, y: 0 } } };
		const deeper: TPiece = { ...bar, params: { depth: 0.05 } };

		expect(expandCommands(project, null, [], [{ type: 'addPiece', piece: moved }])[1]?.message).toContain('Part of Zigzag. Flatten to edit it.');
		expect(expandCommands(project, null, [], [{ type: 'removePieces', pieceIds: ['bar'] }])[0]).toBe(true);
		expect(expandCommands(project, null, [], [{ type: 'addPiece', piece: deeper }])[0]).toBe(true);
		expect(expandCommands(project, null, [], [{ type: 'flattenPattern', groupId: 'g' }])[2]?.commands).toEqual([{ type: 'addGroup', group: { id: 'g', name: 'Zigzag', marbleId: base.marbles[0]?.id ?? '', pieceIds: ['bar'] } }]);
	});

	it('should refuse what it can\'t do in plain words', () => {
		const { project, marbleId, hitId } = projectWithHit();
		expect(expandCommands(project, null, [], [{ type: 'placePiece', pieceType: 'platform', hit: { marbleId, hitId } }])[1]?.message).toContain('no dot yet');
		expect(expandCommands(project, null, [], [{ type: 'placePiece', pieceType: 'platform' }])[1]?.message).toContain('note or a position');
		expect(expandCommands(project, null, [], [{ type: 'applySkin', assetId: 'gone', pieceType: 'platform' }])[1]?.message).toContain('add_asset');
		expect(expandCommands(project, null, [], [{ type: 'placeDecor', source: 'gone', at: { x: 0, y: 0 } }])[1]?.message).toContain("isn't a Decor item");
	});

	it('should fill a Scatter against the run the batch starts from, after a change of look in the same call', async () => {
		// Prepare
		const simulator = await createSimulator();
		const project = loadFixture('zigzag');
		const result = { ...simulator.simulate(project), revision: project.revision };
		simulator.dispose();
		const marbleId = project.marbles[0]?.id ?? '';
		const scatter: TAgentCommand = { type: 'decorPattern', layout: 'scatter', sources: ['decor:star'], density: 0.5, seed: 1 };

		// Act
		const [isDressedOk, dressedErr, dressed] = expandCommands(project, result, [], [{ type: 'updateFilm', film: { wall: { color: '#1d4a2c' } } }, { type: 'updateMarble', marbleId, patch: { labelColor: '#e0202e' } }, scatter]);
		const [isMovedOk, movedErr] = expandCommands(project, result, [], [{ type: 'updateProject', patch: { gravity: project.gravity + 0.1 } }, scatter]);

		// Assert
		expect(dressedErr?.message).toBeUndefined();
		expect(isDressedOk).toBe(true);
		expect(apply(project, dressed?.commands ?? []).film.decor.length).toBeGreaterThan(0);
		// A change to the run in the same call leaves it no run to fill against
		expect(isMovedOk).toBe(false);
		expect(movedErr?.message).toContain('in its own project.execute');
	});
});
