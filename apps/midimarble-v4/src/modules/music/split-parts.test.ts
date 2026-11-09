import { describe, expect, it } from 'vitest';
import { createMarble, createProject, type TProject, type TSong } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import { MIN_HIT_GAP } from './marble-proposal';
import { audibleProject, soundtrackProject } from './mix';
import {
	givePartMarbleNotice,
	namedPart,
	parseSplitProgress,
	parseSplitResult,
	partCountWords,
	partMarbleHits,
	partMixId,
	partNotesTakenBy,
	partNoteTime,
	playablePartNotes,
	removePartsCommands,
	removePartsNotice,
	takenCount,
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
	it('should keep the notes each part suggests on the part, in recording time, and leave Backing alone', () => {
		// Act
		const { song } = splitProject(1);

		// Assert
		expect(song.parts?.map((item) => item.id)).toEqual(['drums', 'bass', 'piano', 'other']);
		const bass = song.parts?.[1];
		expect(bass).toMatchObject({ id: 'bass', name: 'Bass', kind: 'melodic', audio: `${FOLDER}/bass.m4a` });
		expect(bass?.notes.map((note) => note.time)).toEqual([0, 0.5, 1, 1.5, 1.55]);
		expect(bass?.notes[0]).toEqual({ time: 0, pitch: 40, duration: 0.2 });
		expect(bass?.notes.map((note) => partNoteTime(song, note))).toEqual([1, 1.5, 2, 2.5, 2.55]);
		expect(song.backing).toEqual([]);
		// Drums are hits without a pitch
		expect(song.parts?.[0]?.notes.every((note) => note.pitch == null)).toBe(true);
	});

	it('should move the notes with their song, as they are in recording time', () => {
		const { project, song } = splitProject(1);
		const moved = apply(project, [{ type: 'moveSong', songId: song.id, start: 2 }]).songs[0] as TSong;
		expect(moved.parts?.[1]?.notes.map((note) => partNoteTime(moved, note))).toEqual([2, 2.5, 3, 3.5, 3.55]);
	});

	it('should give a new marble copies of the notes one marble can play, at least 180 ms apart, tied to the song', () => {
		// Prepare
		const { song } = splitProject(1);
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');

		// Act
		const hits = partMarbleHits(song, bass);
		const again = partMarbleHits(song, bass);

		// Assert
		expect(hits.map((hit) => hit.time)).toEqual([1, 1.5, 2, 2.5]);
		expect(hits[0]).toMatchObject({ time: 1, pitch: 40, duration: 0.2, songId: song.id });
		for (let index = 1; index < hits.length; index++) expect((hits[index]?.time ?? 0) - (hits[index - 1]?.time ?? 0)).toBeGreaterThanOrEqual(MIN_HIT_GAP - 1e-9);
		// The part keeps its notes, so another marble gets fresh copies
		expect(again.map((hit) => hit.time)).toEqual([1, 1.5, 2, 2.5]);
		expect(again.some((hit) => hits.some((other) => other.id === hit.id))).toBe(false);
		expect(givePartMarbleNotice(bass, hits.length, playablePartNotes(song, bass))).toBe('Bass plays 4 of its 5 notes on a marble of its own: a marble plays one note at a time, 180 ms apart at least.');
		expect(givePartMarbleNotice({ name: 'Drums', kind: 'drums' }, 20, 20)).toBe('Drums plays 20 beats on a marble of its own.');
	});

	it('should leave out notes that fall before 0, where the song is cut', () => {
		const { song } = splitProject(-0.6);
		const piano = song.parts?.[2];
		if (piano == null) throw new Error('No piano');
		expect(playablePartNotes(song, piano)).toBe(14);
		expect(partMarbleHits(song, piano).map((hit) => hit.time)[0]).toBe(0.4);
	});

	it("should color a part's note by the marble that plays it: tied to the song, within 20 ms and of the same pitch", () => {
		// Prepare: Marble 1 plays the first bass note 10 ms late, the second at another pitch and the third off the song
		const { project, song } = splitProject(1);
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');
		const playing = apply(project, [
			{
				type: 'upsertHits',
				marbleId: 'marble-1',
				hits: [
					{ id: 'hit-a', time: 1.01, pitch: 40, songId: song.id },
					{ id: 'hit-b', time: 1.5, pitch: 41, songId: song.id },
					{ id: 'hit-c', time: 2, pitch: 40 },
					{ id: 'hit-d', time: 2.53, pitch: 40, songId: song.id }
				]
			}
		]);

		// Act
		const takenBy = partNotesTakenBy(playing, song, bass);

		// Assert
		expect(takenBy.map((marble) => marble?.id ?? null)).toEqual(['marble-1', null, null, null, null]);
		expect(takenCount(takenBy)).toBe(1);
		// The drums' notes have no pitch: Marble 1's pitched notes at their times are another part's
		const drums = song.parts?.[0];
		if (drums == null) throw new Error('No drums');
		expect(takenCount(partNotesTakenBy(playing, song, drums))).toBe(0);
		const beating = apply(playing, [{ type: 'upsertHits', marbleId: 'marble-1', hits: [{ id: 'hit-e', time: 1.25, songId: song.id }] }]);
		expect(partNotesTakenBy(beating, song, drums).map((marble) => marble?.id ?? null).slice(0, 3)).toEqual([null, 'marble-1', null]);
	});

	it('should remove the parts with their notes in one edit, leaving marbles and Backing as they are', () => {
		// Prepare
		const { project, song } = splitProject(1);
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');
		const given = apply(project, [{ type: 'upsertHits', marbleId: 'marble-1', hits: partMarbleHits(song, bass) }]);

		// Act
		const removed = apply(given, removePartsCommands(given.songs[0] as TSong));

		// Assert
		expect(removed.songs[0]?.parts).toBeUndefined();
		expect(removed.marbles[0]?.hits).toHaveLength(4);
		expect(removed.marbles[0]?.hits.every((hit) => hit.songId === song.id)).toBe(true);
		expect(removePartsNotice(4, 4)).toBe('Removed 4 parts. Marbles keep their 4 notes.');
		expect(removePartsNotice(1, 0)).toBe('Removed 1 part.');
		expect(removePartsCommands(removed.songs[0] as TSong)).toEqual([]);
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
