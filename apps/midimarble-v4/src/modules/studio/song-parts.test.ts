import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Err, Ok } from 'tuple-result';
import { host, type THostSplitPoll } from '@/environment';
import { MIN_HIT_GAP, type TSplitResult } from '@/modules/music';
import { createHistory, createProject, toSongKey, type TSong } from '@/modules/project';
import { StudioCx } from './StudioCx';
import { $expandedSongs } from './timeline/timeline-state';

const song: TSong = { id: 'song-1', name: 'take.mp3', kind: 'audio', path: 'audio/take.mp3', start: 0.5, backing: [] };

const result: TSplitResult = {
	sourceSha256: 'a',
	modelSha256: 'b',
	duration: 4,
	seconds: 12,
	parts: [
		{ id: 'vocals', name: 'Vocals', kind: 'melodic', levelDb: -60, isSilent: true, notes: [] },
		{ id: 'drums', name: 'Drums', kind: 'drums', audio: 'drums.m4a', levelDb: -6, isSilent: false, notes: [{ time: 0.5, duration: 0 }, { time: 1, duration: 0 }] },
		{ id: 'bass', name: 'Bass', kind: 'melodic', audio: 'bass.m4a', levelDb: -4, isSilent: false, notes: [0.5, 1, 1.5, 2].map((time) => ({ time, duration: 0.3, pitch: 40, velocity: 0.6 })) },
		{ id: 'piano', name: 'Piano', kind: 'melodic', audio: 'piano.m4a', levelDb: -8, isSilent: false, notes: [0.5, 1, 1.05, 1.5, 2].map((time) => ({ time, duration: 0.3, pitch: 72, velocity: 0.7 })) }
	]
};

function studio(): StudioCx {
	const cx = new StudioCx();
	cx.$history.set(createHistory({ ...createProject({ title: 'Take' }), songs: [song] }));
	cx.$path.set('/tmp/Take.marble');
	cx.resolveSourceUrl = (item) => `asset://${item.path ?? ''}`;
	return cx;
}

/** The host's answers to polls, one per call, the last repeating */
function polls(...answers: Partial<THostSplitPoll>[]): void {
	let call = 0;
	vi.spyOn(host, 'pollSplit').mockImplementation(async () => {
		const answer = answers[Math.min(call++, answers.length - 1)] ?? {};
		return Ok({ progressJson: null, resultJson: null, errorJson: null, folder: 'audio/parts/abc', ...answer });
	});
}

async function split(cx: StudioCx): Promise<void> {
	polls({ resultJson: JSON.stringify(result) });
	expect((await cx.sources.splitSong(song.id)).status).toBe('done');
}

describe('Split into Parts on a song', () => {
	beforeEach(() => {
		vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 20 });
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
		vi.spyOn(host, 'startSplit').mockResolvedValue(Ok('split-1'));
		vi.spyOn(host, 'stopSplit').mockResolvedValue(undefined);
		$expandedSongs.set([]);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('should say how far it is, then give the song its parts in one undo step, expand it and say how long it took', async () => {
		// Prepare
		const cx = studio();
		polls({ progressJson: '{"phase":"split","done":1,"total":2}' }, { resultJson: JSON.stringify(result) });

		// Act
		const splitting = cx.sources.splitSong(song.id);
		await vi.waitFor(() => expect(cx.$notice.get()?.message).toBe('Splitting into parts · 42%'));
		const progress = cx.$notice.get();
		const ended = await splitting;

		// Assert
		expect(progress?.actions?.map((action) => action.label)).toEqual(['Stop']);
		expect(host.startSplit).toHaveBeenCalledWith('/tmp/Take.marble', '/tmp/Take.marble/audio/take.mp3');
		expect(ended.status).toBe('done');
		const split = cx.project?.songs[0];
		expect(split?.parts?.map((part) => part.name)).toEqual(['Drums', 'Bass', 'Piano']);
		expect(split?.parts?.[2]?.audio).toBe('audio/parts/abc/piano.m4a');
		expect(split?.parts?.map((part) => part.notes.length)).toEqual([2, 4, 5]);
		expect(split?.backing).toEqual([]);
		expect(cx.undoLabel).toBe('Split into Parts');
		expect($expandedSongs.get()).toContain(song.id);
		expect(cx.$notice.get()?.message).toBe('Split into 3 parts · 0:12');
		expect(cx.sources.isSplitting()).toBe(false);
	});

	it('should split one song at a time, stop at once on Stop and leave the song as it was', async () => {
		// Prepare
		const cx = studio();
		polls({ progressJson: '{"phase":"download","received":1000000,"total":59965825}' });

		// Act
		const stopped = cx.sources.splitSong(song.id);
		await vi.waitFor(() => expect(cx.$notice.get()?.message).toBe('Downloading the splitter · 60 MB'));
		const second = await cx.sources.splitSong(song.id);
		cx.$notice.get()?.actions?.[0]?.run();

		// Assert
		expect(second).toMatchObject({ status: 'failed', kind: 'start' });
		expect(await stopped).toEqual({ status: 'stopped' });
		expect(host.stopSplit).toHaveBeenCalledWith('split-1');
		expect(cx.project?.songs[0]?.parts).toBeUndefined();
		expect(cx.$notice.get()).toBeNull();
	});

	it('should say plainly what went wrong and offer Try Again, which splits again', async () => {
		// Prepare
		const cx = studio();
		polls({ errorJson: '{"kind":"download","message":"connection refused"}' });

		// Act
		const failed = await cx.sources.splitSong(song.id);
		const notice = cx.$notice.get();
		polls({ resultJson: JSON.stringify(result) });
		notice?.actions?.find((action) => action.label === 'Try Again')?.run();

		// Assert
		expect(failed).toEqual({ status: 'failed', kind: 'download', details: 'connection refused' });
		expect(notice).toMatchObject({ tone: 'error', message: "Can't download the splitter. Check the internet connection, then try again.", details: 'connection refused' });
		await vi.waitFor(() => expect(cx.project?.songs[0]?.parts).toHaveLength(3));
	});

	it('should say the host’s refusal to start as it says it', async () => {
		const cx = studio();
		vi.mocked(host.startSplit).mockResolvedValue(Err(new Error('The project has no package to keep the parts in. Save it first.')));
		expect(await cx.sources.splitSong(song.id)).toEqual({ status: 'failed', kind: 'start', details: 'The project has no package to keep the parts in. Save it first.' });
		expect(cx.$notice.get()?.message).toBe('The project has no package to keep the parts in. Save it first.');
	});

	it('should give a part a marble named after it with its notes, one at a time at least 180 ms apart, and move them to a marble given later', async () => {
		// Prepare
		const cx = studio();
		await split(cx);

		// Act
		const marbleId = cx.sources.givePartMarble(song.id, 'piano')?.marbleId;

		// Assert
		const project = cx.project;
		const marble = project?.marbles.find((item) => item.id === marbleId);
		expect(marble?.name).toBe('Piano');
		expect(marble?.hits.map((hit) => hit.time)).toEqual([1, 1.5, 2, 2.5]);
		expect(marble?.hits.every((hit) => hit.songId === song.id && hit.pitch === 72)).toBe(true);
		for (let index = 1; index < (marble?.hits.length ?? 0); index++) expect((marble?.hits[index]?.time ?? 0) - (marble?.hits[index - 1]?.time ?? 0)).toBeGreaterThanOrEqual(MIN_HIT_GAP - 1e-9);
		// Released a short drop before its first note
		expect(marble?.start.time).toBeCloseTo(0.5);
		// The part keeps its notes and Backing stays empty
		expect(project?.songs[0]?.parts?.[2]?.notes).toHaveLength(5);
		expect(project?.songs[0]?.backing).toEqual([]);
		expect(cx.undoLabel).toBe('Give Part a Marble');
		expect(cx.$notice.get()?.message).toBe('Piano plays 4 notes · 1 skipped, too close to its notes');
		expect(cx.$selection.get()).toEqual([marbleId]);
		// Again, a new marble takes the notes: a part's note is one marble's at most
		const again = cx.sources.givePartMarble(song.id, 'piano')?.marbleId;
		const second = cx.project?.marbles.find((item) => item.id === again);
		expect(second?.name).toBe('Piano 2');
		expect(second?.hits.map((hit) => hit.id)).toEqual(marble?.hits.map((hit) => hit.id));
		expect(cx.project?.marbles.find((item) => item.id === marbleId)?.hits).toEqual([]);
		expect(cx.$notice.get()?.message).toBe('Piano 2 plays 4 notes · 4 moved from Piano · 1 skipped, too close to its notes');
		// Undo takes the new marble away in one step and gives the first its notes back
		cx.undo();
		expect(cx.project?.marbles.some((item) => item.id === again)).toBe(false);
		expect(cx.project?.marbles.find((item) => item.id === marbleId)?.hits).toHaveLength(4);
		expect(cx.project?.songs[0]?.parts?.[2]?.notes).toHaveLength(5);
	});

	it("should leave a split recording's parts behind when the song's file is replaced", async () => {
		// Prepare
		const cx = studio();
		await split(cx);
		cx.sources.givePartMarble(song.id, 'bass');
		const samples = new Float32Array(48000).fill(0.25);
		vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(4))));
		vi.stubGlobal('OfflineAudioContext', class {
			decodeAudioData = async (): Promise<unknown> => ({ numberOfChannels: 1, length: samples.length, sampleRate: 12000, duration: 4, getChannelData: () => samples });
		});
		vi.spyOn(host, 'importSource').mockResolvedValue(Ok('audio/take-2.mp3'));
		vi.spyOn(host, 'readFile').mockResolvedValue(Ok(new ArrayBuffer(4)));

		// Act
		await cx.sources.importAudio({ name: 'take-2.mp3', path: '/songs/take-2.mp3' }, song.id);

		// Assert
		const replaced = cx.project?.songs[0];
		expect(replaced).toMatchObject({ id: song.id, path: 'audio/take-2.mp3' });
		expect(replaced?.parts).toBeUndefined();
		expect(replaced?.backing).toEqual([]);
		expect(cx.project?.marbles.find((marble) => marble.name === 'Bass')?.hits.every((hit) => hit.songId === song.id)).toBe(true);
	});

	it('should remove the parts as one undo step, marbles keeping their notes, and bring them back with Undo', async () => {
		// Prepare
		const cx = studio();
		await split(cx);
		cx.sources.givePartMarble(song.id, 'bass');
		cx.$selection.set([toSongKey(song.id)]);

		// Act
		const removed = cx.sources.removeParts(song.id);

		// Assert
		expect(removed).toBe(true);
		expect(cx.project?.songs[0]?.parts).toBeUndefined();
		expect(cx.project?.songs[0]?.backing).toEqual([]);
		const bass = cx.project?.marbles.find((marble) => marble.name === 'Bass');
		expect(bass?.hits).toHaveLength(4);
		expect(bass?.hits.every((hit) => hit.songId === song.id)).toBe(true);
		expect(cx.$notice.get()?.message).toBe('Removed 3 parts. Marbles keep their 4 notes.');

		// Act
		cx.undo();

		// Assert
		expect(cx.project?.songs[0]?.parts).toHaveLength(3);
		expect(cx.project?.songs[0]?.parts?.[1]?.notes).toHaveLength(4);
	});
});
