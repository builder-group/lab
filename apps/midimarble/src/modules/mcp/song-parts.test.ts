import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ok } from 'tuple-result';
import { host } from '@/environment';
import type { TSplitResult } from '@/modules/music';
import { createHistory, createProject, type TSong } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';
import { StudioCx } from '@/modules/studio';
import { runTool } from './mcp-tools';

const samples = new Float32Array(48000).fill(0.25);
const song: TSong = { id: 'song-1', name: 'take.mp3', kind: 'audio', path: 'audio/take.mp3', start: 0, backing: [] };

const result: TSplitResult = {
	sourceSha256: 'a',
	modelSha256: 'b',
	duration: 4,
	seconds: 9,
	parts: [
		{ id: 'vocals', name: 'Vocals', kind: 'melodic', audio: 'vocals.m4a', levelDb: -9, isSilent: false, notes: [0.5, 1, 1.5].map((time) => ({ time, duration: 0.3, pitch: 76 })) },
		{ id: 'drums', name: 'Drums', kind: 'drums', audio: 'drums.m4a', levelDb: -6, isSilent: false, notes: [{ time: 0.5, duration: 0 }] },
		{ id: 'guitar', name: 'Guitar', kind: 'melodic', levelDb: -60, isSilent: true, notes: [] },
		{ id: 'bass', name: 'Bass', kind: 'melodic', audio: 'bass.m4a', levelDb: -4, isSilent: false, notes: [0.5, 1].map((time) => ({ time, duration: 0.3, pitch: 40 })) }
	]
};

/** A studio with a recording, whose run follows the project at once, as the simulation worker would */
function studio(): StudioCx {
	const cx = new StudioCx();
	const settle = (revision: number, length: number): void => cx.simulation.$result.set({ revision, duration: length, marbles: [], pieces: [], contacts: [], hits: [], stats: { computeMs: 0, reusedUntil: 0, steps: 0 } } as unknown as TSimulationResult);
	const project = { ...createProject({ title: 'Take' }), songs: [song] };
	cx.$history.set(createHistory(project));
	cx.$path.set('/tmp/Take.marble');
	cx.resolveSourceUrl = (item) => `asset://${item.path ?? ''}`;
	settle(project.revision, project.length);
	cx.$history.listen(({ value }) => {
		if (value != null) settle(value.present.revision, value.present.length);
	});
	return cx;
}

function textOf(reply: { content: { type: string; text?: string }[] }): string {
	return reply.content[0]?.text ?? '';
}

describe('Agents and Split into Parts', () => {
	beforeEach(() => {
		vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 40 });
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
		vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(4))));
		vi.stubGlobal('OfflineAudioContext', class {
			decodeAudioData = async (): Promise<unknown> => ({ numberOfChannels: 1, length: samples.length, sampleRate: 12000, duration: 4, getChannelData: () => samples });
		});
		vi.spyOn(host, 'pickedFileUrl').mockReturnValue('asset://take.mp3');
		vi.spyOn(host, 'importSource').mockResolvedValue(Ok('audio/take.mp3'));
		vi.spyOn(host, 'startSplit').mockResolvedValue(Ok('split-1'));
		vi.spyOn(host, 'pollSplit').mockResolvedValue(Ok({ progressJson: null, resultJson: JSON.stringify(result), errorJson: null, folder: 'audio/parts/abc' }));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('should split the only song when asked, answering once done with each part and its notes', async () => {
		// Prepare
		const cx = studio();

		// Act
		const reply = await runTool(cx, 'run_command', { id: 'song.splitParts' });

		// Assert
		expect(reply.isError).toBe(false);
		expect(textOf(reply)).toContain("take.mp3's parts: Vocals (3 notes, 0 played by marbles), Drums (1 beat, 0 played by marbles), Bass (2 notes, 0 played by marbles)");
		expect(cx.project?.songs[0]?.parts).toHaveLength(3);
		expect(cx.project?.songs[0]?.backing).toEqual([]);
		expect(cx.undoLabel).toBe('Agent: Split into Parts');
	});

	it('should give the part it names a marble as often as asked, list what marbles play, and remove the parts again', async () => {
		// Prepare
		const cx = studio();
		await runTool(cx, 'run_command', { id: 'song.splitParts', args: { songId: song.id } });

		// Act
		const given = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'vocals' } });
		const again = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'Vocals' } });
		const missing = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'Piano' } });
		const state = JSON.parse(textOf(await runTool(cx, 'get_state', {}))) as { song: { songs: { parts: { name: string; notes: number; taken: number; takenBy: Record<string, number> }[] }[] } };
		const removed = await runTool(cx, 'run_command', { id: 'song.removeParts' });

		// Assert
		expect(given.isError).toBe(false);
		expect(again.isError).toBe(false);
		expect(textOf(missing)).toContain('take.mp3 has no part called Piano');
		const vocals = cx.project?.marbles.filter((marble) => marble.name.startsWith('Vocals'));
		expect(vocals?.map((marble) => marble.name)).toEqual(['Vocals', 'Vocals 2']);
		// A part's note is one marble's at most: the second marble takes them from the first
		expect(vocals?.map((marble) => marble.hits.map((hit) => hit.time))).toEqual([[], [0.5, 1, 1.5]]);
		expect(state.song.songs[0]?.parts.map((part) => [part.name, part.notes, part.taken])).toEqual([
			['Vocals', 3, 3],
			['Drums', 1, 0],
			['Bass', 2, 0]
		]);
		expect(Object.values(state.song.songs[0]?.parts[0]?.takenBy ?? {})).toEqual([3]);
		expect(removed.isError).toBe(false);
		expect(cx.project?.songs[0]?.parts).toBeUndefined();
		expect(cx.project?.marbles.filter((marble) => marble.hits.length > 0)).toHaveLength(1);
	});

	it("should hand a stretch of a part's notes to a marble it names, free them with marbleId null, and say when nothing changes", async () => {
		// Prepare
		const cx = studio();
		await runTool(cx, 'run_command', { id: 'song.splitParts', args: { songId: song.id } });

		// Act
		const given = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'Vocals', from: 0.9, to: 2, marbleId: 'Marble 1' } });
		const again = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'Vocals', from: 0.9, to: 2, marbleId: 'Marble 1' } });
		const marble = cx.project?.marbles[0];
		const freed = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'Vocals', from: 1.2, marbleId: null } });
		const empty = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'Vocals', from: 3, to: 4 } });
		const unknown = await runTool(cx, 'run_command', { id: 'song.giveMarble', args: { part: 'Vocals', marbleId: 'Marble 9' } });

		// Assert
		expect(given.isError).toBe(false);
		expect(textOf(given)).toContain('Marble 1 plays 2 notes');
		expect(marble?.hits.map((hit) => hit.time)).toEqual([1, 1.5]);
		expect(again.isError).toBe(true);
		expect(textOf(again)).toContain("Marble 1 plays Vocals's notes from 0:00.90 to 0:02.00 already");
		expect(freed.isError).toBe(false);
		expect(cx.project?.marbles[0]?.hits.map((hit) => hit.time)).toEqual([1]);
		expect(textOf(empty)).toContain('Vocals has no notes from 0:03.00 to 0:04.00.');
		expect(textOf(unknown)).toContain('There is no marble Marble 9');
		expect(cx.project?.marbles).toHaveLength(1);
	});

	it('should import a recording whole and point to song.splitParts, refusing split and parts for it', async () => {
		// Prepare
		const cx = studio();

		// Act
		const split = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/songs/take.mp3', split: true } });
		const parts = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/songs/take.mp3', parts: ['Bass'] } });
		const imported = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/songs/take.mp3' } });

		// Assert
		expect(textOf(split)).toContain('song.splitParts');
		expect(textOf(parts)).toContain('song.splitParts');
		expect(imported.isError).toBe(false);
		expect(textOf(imported)).toContain('song.splitParts finds its parts');
		expect(host.startSplit).not.toHaveBeenCalled();
	});
});
