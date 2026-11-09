import { describe, expect, it } from 'vitest';
import { BACKING_ID, createMarble, createProject, type TProject, type TSong } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import { MIN_HIT_GAP } from './marble-proposal';
import { audibleProject, soundtrackProject } from './mix';
import {
	namedPart,
	parseSplitProgress,
	parseSplitResult,
	partCountWords,
	partMarbleHitIds,
	partMixId,
	partNotes,
	removePartsCommands,
	removePartsCounts,
	removePartsNotice,
	splitDoneNotice,
	splitFailureKind,
	splitFailureWords,
	splitFraction,
	splitProgressWords,
	splitSongCommands,
	type TSplitPart,
	type TSplitResult
} from './split-parts';
import { backingVoices } from './synthesize';

function part(id: string, kind: 'melodic' | 'drums', notes: { time: number; pitch?: number }[], isSilent = false): TSplitPart {
	const name = id.charAt(0).toUpperCase() + id.slice(1);
	return { id, name, kind, ...(isSilent ? {} : { audio: `${id}.m4a` }), levelDb: isSilent ? -60 : -6, isSilent, notes: notes.map((note) => ({ duration: 0.2, ...note })) };
}

function steady(count: number, pitch: number, every = 0.5): { time: number; pitch: number }[] {
	return Array.from({ length: count }, (_, index) => ({ time: index * every, pitch }));
}

const result: TSplitResult = {
	sourceSha256: 'a',
	modelSha256: 'b',
	duration: 10,
	seconds: 48.4,
	parts: [
		part('vocals', 'melodic', [], true),
		part('drums', 'drums', steady(20, 0, 0.25).map(({ time }) => ({ time }))),
		// Two notes 50 ms apart: one marble plays only the first
		part('bass', 'melodic', [...steady(4, 40), { time: 1.55, pitch: 43 }]),
		part('guitar', 'melodic', [], true),
		part('piano', 'melodic', steady(16, 72)),
		part('other', 'melodic', steady(2, 90))
	]
};

const FOLDER = 'audio/parts/0123456789abcdef';

/** A project with one recording at `start` and one marble, split with `result` */
function splitProject(start = 1): { project: TProject; song: TSong } {
	const song: TSong = { id: 'song-1', name: 'take.wav', kind: 'audio', path: 'audio/take.wav', start, backing: [] };
	const base = { ...createProject({ title: 'Take' }), songs: [song], marbles: [createMarble(0, { x: 0, y: 0.6 }, 'marble-1')] };
	const project = apply(base, splitSongCommands(song, result, FOLDER));
	return { project, song: project.songs[0] as TSong };
}

describe('Split into Parts on a song', () => {
	it('should give the song the parts it has, their sound in the package and their notes in its Backing at timeline times', () => {
		// Act
		const { project, song } = splitProject(1);

		// Assert
		expect(song.parts?.map((item) => item.id)).toEqual(['drums', 'bass', 'piano', 'other']);
		expect(song.parts?.[1]).toEqual({ id: 'bass', name: 'Bass', kind: 'melodic', audio: `${FOLDER}/bass.m4a` });
		expect(song.backing).toHaveLength(20 + 5 + 16 + 2);
		const bass = partNotes(project, song.id, 'bass');
		expect(bass.every((note) => note.ownerId === BACKING_ID)).toBe(true);
		expect(bass.map((note) => note.hit.time)).toEqual([1, 1.5, 2, 2.5, 2.55]);
		expect(bass[0]?.hit).toMatchObject({ pitch: 40, duration: 0.2, part: 'bass' });
		// Drums are hits without a pitch
		expect(partNotes(project, song.id, 'drums').every((note) => note.hit.pitch == null)).toBe(true);
	});

	it("should leave out notes that would fall before 0, where the song is cut", () => {
		const { project, song } = splitProject(-0.6);
		expect(partNotes(project, song.id, 'piano').map((note) => note.hit.time)).toEqual(steady(16, 72).slice(2).map(({ time }) => Math.round((time - 0.6) * 10000) / 10000));
	});

	it('should give a part a marble of the notes one marble can play, at least 180 ms apart, and keep the rest in Backing', () => {
		// Prepare
		const { project, song } = splitProject(1);

		// Act
		const hitIds = partMarbleHitIds(project, song.id, 'bass');

		// Assert
		const times = partNotes(project, song.id, 'bass').filter((note) => hitIds.includes(note.hit.id)).map((note) => note.hit.time);
		expect(times).toEqual([1, 1.5, 2, 2.5]);
		for (let index = 1; index < times.length; index++) expect((times[index] ?? 0) - (times[index - 1] ?? 0)).toBeGreaterThanOrEqual(MIN_HIT_GAP - 1e-9);
	});

	it('should hand only the notes still in Backing to a new marble', () => {
		// Prepare: one bass note is on Marble 1 already
		const { project, song } = splitProject(1);
		const first = partNotes(project, song.id, 'bass')[0]?.hit.id ?? '';
		const handed = apply(project, [{ type: 'assignHits', hitIds: [first], marbleId: 'marble-1' }]);

		// Act
		const hitIds = partMarbleHitIds(handed, song.id, 'bass');

		// Assert
		expect(hitIds).not.toContain(first);
		expect(handed.marbles[0]?.hits[0]).toMatchObject({ id: first, songId: song.id, part: 'bass' });
	});

	it('should remove the parts and their Backing notes in one edit, leaving the marbles their notes without a part', () => {
		// Prepare
		const { project, song } = splitProject(1);
		const handed = apply(project, [{ type: 'assignHits', hitIds: partNotes(project, song.id, 'piano').slice(0, 3).map((note) => note.hit.id), marbleId: 'marble-1' }]);

		// Act
		const counts = removePartsCounts(handed, song.id);
		const removed = apply(handed, removePartsCommands(handed, song.id));

		// Assert
		expect(counts).toEqual({ parts: 4, backing: 40, onMarbles: 3 });
		expect(removed.songs[0]?.parts).toBeUndefined();
		expect(removed.songs[0]?.backing).toEqual([]);
		expect(removed.marbles[0]?.hits).toHaveLength(3);
		expect(removed.marbles[0]?.hits.every((hit) => hit.part == null && hit.songId === song.id)).toBe(true);
		expect(removePartsNotice(counts)).toBe('Removed 4 parts and their 40 Backing notes. Marbles keep their 3 notes.');
		expect(removePartsCommands(removed, song.id)).toEqual([]);
	});

	it("should keep the parts' notes silent, as the recording plays them", () => {
		const { project } = splitProject(1);
		expect(backingVoices(project)).toEqual([]);
	});
});

describe('Mute and Solo of a part', () => {
	it('should play the recording whole until a part is soloed or muted, then the parts heard', () => {
		// Prepare
		const { project, song } = splitProject(1);
		const piano = partMixId(song.id, 'piano');

		// Act
		const whole = audibleProject(project, { muted: [], solo: [] });
		const soloed = audibleProject(project, { muted: [], solo: [piano] });
		const muted = audibleProject(project, { muted: [piano], solo: [] });

		// Assert
		expect(whole.songs.map((item) => item.path)).toEqual(['audio/take.wav']);
		expect(soloed.songs.map((item) => item.path)).toEqual([`${FOLDER}/piano.m4a`]);
		expect(soloed.songs[0]?.start).toBe(1);
		expect(muted.songs.map((item) => item.path)).toEqual([`${FOLDER}/drums.m4a`, `${FOLDER}/bass.m4a`, `${FOLDER}/other.m4a`]);
	});

	it('should let the song’s own Mute and Solo win over its parts', () => {
		const { project, song } = splitProject(1);
		const piano = partMixId(song.id, 'piano');
		expect(audibleProject(project, { muted: [song.id], solo: [piano] }).songs).toEqual([]);
		expect(audibleProject(project, { muted: [piano], solo: [song.id] }).songs.map((item) => item.path)).toEqual(['audio/take.wav']);
	});

	it('should export the recording whole whatever its parts’ Mute', () => {
		const { project, song } = splitProject(1);
		expect(soundtrackProject(project, { muted: [partMixId(song.id, 'piano')], solo: [partMixId(song.id, 'bass')] }).songs.map((item) => item.path)).toEqual(['audio/take.wav']);
	});
});

describe('Split into Parts words', () => {
	it('should read what the helper writes and refuse what it does not', () => {
		const [isOk, , parsed] = parseSplitResult(JSON.stringify(result));
		expect(isOk).toBe(true);
		expect(parsed?.parts).toHaveLength(6);
		expect(parseSplitResult('{"parts":3}')[0]).toBe(false);
		expect(parseSplitResult('not json')[0]).toBe(false);
		expect(parseSplitProgress('{"phase":"split","done":3,"total":12}')).toEqual({ phase: 'split', done: 3, total: 12 });
		expect(parseSplitProgress('{"phase":"done"}')).toBeNull();
	});

	it('should say how far it is: the download, then splitting with the notes last', () => {
		expect(splitProgressWords({ phase: 'download', received: 1e6, total: 59_965_825 }, '')).toBe('Downloading the splitter · 60 MB');
		expect(splitProgressWords({ phase: 'split', done: 6, total: 12 }, 'about 20 s left')).toBe('Splitting into parts · 42% · about 20 s left');
		expect(splitFraction({ phase: 'notes', done: 6, total: 6 })).toBe(1);
		expect(splitFraction(null)).toBe(0);
	});

	it('should say what came of it and what went wrong in plain words', () => {
		expect(splitDoneNotice(result)).toBe('Split into 4 parts · 0:48');
		expect(partCountWords({ kind: 'drums' }, 128)).toBe('128 beats');
		expect(partCountWords({ kind: 'melodic' }, 1)).toBe('1 note');
		expect(splitFailureWords('download', 'take.mp3')).toBe("Can't download the splitter. Check the internet connection, then try again.");
		expect(splitFailureWords('split', 'take.mp3')).toBe("take.mp3 couldn't be split into parts. Try again.");
		expect(splitFailureKind('stopped')).toBe('stopped');
		expect(splitFailureKind('anything')).toBe('split');
	});

	it('should find the part an agent names, by name or id', () => {
		const { song } = splitProject(1);
		expect(namedPart(song.parts ?? [], ' bass')?.id).toBe('bass');
		expect(namedPart(song.parts ?? [], 'Piano')?.id).toBe('piano');
		expect(namedPart(song.parts ?? [], 'Vocals')).toBeUndefined();
	});
});
