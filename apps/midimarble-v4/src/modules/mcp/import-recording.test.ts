import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ok } from 'tuple-result';
import { host } from '@/environment';
import type { TSplitResult } from '@/modules/music';
import { createHistory, createProject } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';
import { StudioCx } from '@/modules/studio';
import { runTool } from './mcp-tools';

const samples = new Float32Array(48000).fill(0.25);

const result: TSplitResult = {
	sourceSha256: 'a',
	modelSha256: 'b',
	duration: 4,
	seconds: 9,
	parts: [
		{ id: 'vocals', name: 'Vocals', kind: 'melodic', audio: 'vocals.wav', levelDb: -9, isSilent: false, notes: [0.5, 1, 1.5].map((time) => ({ time, duration: 0.3, pitch: 76 })) },
		{ id: 'drums', name: 'Drums', kind: 'drums', audio: 'drums.wav', levelDb: -6, isSilent: false, notes: [{ time: 0.5, duration: 0 }] },
		{ id: 'guitar', name: 'Guitar', kind: 'melodic', audio: 'guitar.wav', levelDb: -60, isSilent: true, notes: [] },
		{ id: 'bass', name: 'Bass', kind: 'melodic', audio: 'bass.wav', levelDb: -4, isSilent: false, notes: [0.5, 1].map((time) => ({ time, duration: 0.3, pitch: 40 })) }
	]
};

/** A studio whose run follows the project at once, as the simulation worker would */
function studio(): StudioCx {
	const cx = new StudioCx();
	const settle = (revision: number, length: number): void => cx.simulation.$result.set({ revision, duration: length, marbles: [], pieces: [], contacts: [], hits: [], stats: { computeMs: 0, reusedUntil: 0, steps: 0 } } as unknown as TSimulationResult);
	const project = createProject({ title: 'Song' });
	cx.$history.set(createHistory(project));
	cx.$path.set('/tmp/Song.marble');
	cx.resolveSourceUrl = (song) => `asset://${song.path ?? ''}`;
	settle(project.revision, project.length);
	cx.$history.listen(({ value }) => {
		if (value != null) settle(value.present.revision, value.present.length);
	});
	return cx;
}

function textOf(reply: { content: { type: string; text?: string }[] }): string {
	return reply.content[0]?.text ?? '';
}

describe('An agent importing a recording', () => {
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
		vi.spyOn(host, 'pollSplit').mockResolvedValue(Ok({ progressJson: null, resultJson: JSON.stringify(result), errorJson: null, folder: '.cache/parts/abc' }));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('should split it and give the parts it names a marble each, saying what each part became', async () => {
		// Prepare
		const cx = studio();

		// Act
		const reply = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/songs/take.mp3', split: true, parts: ['Bass', 'drums'] } });

		// Assert
		expect(reply.isError).toBe(false);
		const said = JSON.parse(textOf(reply)) as { parts: { name: string; as: string }[] };
		expect(said.parts).toEqual([
			{ name: 'Vocals', notes: 3, as: 'not used' },
			{ name: 'Drums', notes: 1, as: 'marble' },
			{ name: 'Guitar', notes: 0, as: 'silent' },
			{ name: 'Bass', notes: 2, as: 'marble' }
		]);
		expect(cx.project?.marbles.map((marble) => marble.name)).toEqual(['Drums', 'Bass']);
		expect(cx.project?.songs[0]?.kind).toBe('audio');
	});

	it('should name the parts there are when one it asks for isn’t there, and import nothing', async () => {
		// Prepare
		const cx = studio();

		// Act
		const reply = await runTool(cx, 'run_command', { id: 'file.importMidi', args: { path: '/songs/take.mp3', parts: ['Melody'] } });

		// Assert
		expect(reply.isError).toBe(true);
		expect(textOf(reply)).toContain('take.mp3 has no part called Melody. Its parts are Vocals (3 notes), Drums (1 beat), Guitar (Silent), Bass (2 notes).');
		expect(cx.project?.songs).toEqual([]);
		expect(cx.sources.$recordingImport.get()).toBeNull();
	});

	it('should refuse a split of a MIDI file', async () => {
		// Act
		const reply = await runTool(studio(), 'run_command', { id: 'file.importMidi', args: { path: '/songs/song.mid', split: true } });

		// Assert
		expect(textOf(reply)).toContain("song.mid is a MIDI file, whose parts are its tracks already: args.split is for a recording.");
	});
});
