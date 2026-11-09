import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Err, Ok } from 'tuple-result';
import { host, type THostSplitPoll } from '@/environment';
import type { TSplitResult } from '@/modules/music';
import { createHistory, createProject } from '@/modules/project';
import { StudioCx } from './StudioCx';

const samples = new Float32Array(48000).fill(0.25);
const file = { name: 'take.mp3', path: '/songs/take.mp3' };

const result: TSplitResult = {
	sourceSha256: 'a',
	modelSha256: 'b',
	duration: 4,
	seconds: 12,
	parts: [
		{ id: 'vocals', name: 'Vocals', kind: 'melodic', audio: 'vocals.wav', levelDb: -60, isSilent: true, notes: [] },
		{ id: 'drums', name: 'Drums', kind: 'drums', audio: 'drums.wav', levelDb: -6, isSilent: false, notes: [{ time: 0.5, duration: 0 }, { time: 1, duration: 0 }] },
		{ id: 'bass', name: 'Bass', kind: 'melodic', audio: 'bass.wav', levelDb: -4, isSilent: false, notes: [0.5, 1, 1.5, 2].map((time) => ({ time, duration: 0.3, pitch: 40, velocity: 0.6 })) },
		{ id: 'piano', name: 'Piano', kind: 'melodic', audio: 'piano.wav', levelDb: -8, isSilent: false, notes: [0.5, 1, 1.05, 1.5, 2].map((time) => ({ time, duration: 0.3, pitch: 72, velocity: 0.7 })) }
	]
};

function studio(): StudioCx {
	const cx = new StudioCx();
	cx.$history.set(createHistory(createProject({ title: 'Song' })));
	cx.$path.set('/tmp/Song.marble');
	cx.resolveSourceUrl = (song) => `asset://${song.path ?? ''}`;
	return cx;
}

/** The host's answers to polls, one per call, the last repeating */
function polls(...answers: Partial<THostSplitPoll>[]): void {
	let call = 0;
	vi.spyOn(host, 'pollSplit').mockImplementation(async () => {
		const answer = answers[Math.min(call++, answers.length - 1)] ?? {};
		return Ok({ progressJson: null, resultJson: null, errorJson: null, folder: '.cache/parts/abc', ...answer });
	});
}

describe('Importing a recording with Split into Parts', () => {
	beforeEach(() => {
		vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 20 });
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
		vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(4))));
		vi.stubGlobal('OfflineAudioContext', class {
			decodeAudioData = async (): Promise<unknown> => ({ numberOfChannels: 1, length: samples.length, sampleRate: 12000, duration: 4, getChannelData: () => samples });
		});
		vi.spyOn(host, 'startSplit').mockResolvedValue(Ok('split-1'));
		vi.spyOn(host, 'stopSplit').mockResolvedValue(undefined);
		vi.spyOn(host, 'importSource').mockResolvedValue(Ok('audio/take.mp3'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('should show the progress, then list the parts with the melody checked and say how long it took', async () => {
		// Prepare
		const cx = studio();
		polls({ progressJson: '{"phase":"split","done":1,"total":2}' }, { resultJson: JSON.stringify(result) });
		cx.sources.openRecording(file);

		// Act
		const splitting = cx.sources.splitRecording();
		await vi.waitFor(() => expect(cx.sources.$recordingImport.get()?.split).toMatchObject({ status: 'running', progress: { phase: 'split', done: 1 } }));
		const ended = await splitting;

		// Assert
		expect(ended.status).toBe('done');
		expect(cx.sources.$recordingImport.get()?.chosen).toEqual(['piano']);
		expect(cx.$notice.get()?.message).toBe('Split into 3 parts · 0:12');
	});

	it('should import the song with a marble per chosen part, its notes beats tied to the recording', async () => {
		// Prepare
		const cx = studio();
		polls({ resultJson: JSON.stringify(result) });
		cx.sources.openRecording(file);
		await cx.sources.splitRecording();
		cx.sources.chooseParts(['piano', 'bass']);

		// Act
		await cx.sources.confirmRecordingImport();

		// Assert
		const project = cx.project;
		const song = project?.songs[0];
		expect(song).toMatchObject({ kind: 'audio', path: 'audio/take.mp3', name: 'take.mp3' });
		expect(project?.marbles.map((marble) => marble.name)).toEqual(['Bass', 'Piano']);
		const piano = project?.marbles[1];
		// 1.05 s comes too soon after 1 s for one marble
		expect(piano?.hits.map((hit) => Math.round((hit.time - (song?.start ?? 0)) * 100) / 100)).toEqual([0.5, 1, 1.5, 2]);
		expect(piano?.hits.every((hit) => hit.pitch == null && hit.songId === song?.id)).toBe(true);
		expect(cx.sources.$recordingImport.get()).toBeNull();
	});

	it('should bring the song in alone without a split, as before', async () => {
		// Prepare
		const cx = studio();
		cx.sources.openRecording(file);

		// Act
		await cx.sources.confirmRecordingImport();

		// Assert
		expect(cx.project?.songs).toHaveLength(1);
		expect(cx.project?.marbles.every((marble) => marble.hits.length === 0)).toBe(true);
		expect(host.startSplit).not.toHaveBeenCalled();
	});

	it('should stop at once on Stop and say plainly when the splitter can’t be downloaded', async () => {
		// Prepare
		const cx = studio();
		polls({ progressJson: '{"phase":"download","received":1000000,"total":59965825}' });
		cx.sources.openRecording(file);

		// Act
		const stopped = cx.sources.splitRecording();
		await vi.waitFor(() => expect(cx.sources.$recordingImport.get()?.split.status).toBe('running'));
		cx.sources.stopSplit();

		// Assert
		expect((await stopped).status).toBe('idle');
		expect(host.stopSplit).toHaveBeenCalledWith('split-1');

		// Act
		polls({ errorJson: '{"kind":"download","message":"connection refused"}' });
		const failed = await cx.sources.splitRecording();

		// Assert
		expect(failed).toEqual({ status: 'failed', kind: 'download', details: 'connection refused' });
	});

	it('should say so when the helper can’t start', async () => {
		// Prepare
		const cx = studio();
		vi.mocked(host.startSplit).mockResolvedValue(Err(new Error('Another recording is being split.')));
		cx.sources.openRecording(file);

		// Act
		const ended = await cx.sources.splitRecording();

		// Assert
		expect(ended).toEqual({ status: 'failed', kind: 'start', details: 'Another recording is being split.' });
	});
});
