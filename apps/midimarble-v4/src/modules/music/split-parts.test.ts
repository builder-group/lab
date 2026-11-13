import { describe, expect, it } from 'vitest';
import { createMarble, createProject, parsePartNoteKey, toHitKey, toPartNoteKey, type TProject, type TSong } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import { MIN_HIT_GAP } from './marble-proposal';
import { audibleProject, soundtrackProject } from './mix';
import {
	namedPart,
	parseSplitProgress,
	parseSplitResult,
	partCountWords,
	partHandOverNotice,
	partMarbleName,
	partMixId,
	partNoteHandOver,
	partNoteKeys,
	partNotesTakenBy,
	partNoteTime,
	removePartsCommands,
	selectedPartNotes,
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

	it('should hand free notes to a marble as new notes tied to the song, one at a time at least 180 ms apart', () => {
		// Prepare
		const { project, song } = splitProject(1);
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');

		// Act
		const plan = partNoteHandOver(project, song, bass, [0, 1, 2, 3, 4], project.marbles[0] ?? null);
		const again = partNoteHandOver(project, song, bass, [0, 1, 2, 3, 4], { id: 'new', hits: [] });

		// Assert
		expect(plan.copies.map((hit) => hit.time)).toEqual([1, 1.5, 2, 2.5]);
		expect(plan.copies[0]).toMatchObject({ time: 1, pitch: 40, duration: 0.2, songId: song.id });
		for (let index = 1; index < plan.copies.length; index++) expect((plan.copies[index]?.time ?? 0) - (plan.copies[index - 1]?.time ?? 0)).toBeGreaterThanOrEqual(MIN_HIT_GAP - 1e-9);
		expect(plan).toMatchObject({ moving: [], dropping: [], already: 0, tooClose: 1 });
		// The part keeps its notes, so the same notes make fresh notes for a new marble
		expect(again.copies.some((hit) => plan.copies.some((other) => other.id === hit.id))).toBe(false);
	});

	it('should move a note another marble plays, leave those the marble plays and free them for None', () => {
		// Prepare: Marble 1 plays the first bass note; Marble 2 the second, with a stray copy of it on Marble 3
		const { project: split, song } = splitProject(1);
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');
		const project = apply({ ...split, marbles: [...split.marbles, createMarble(1, { x: 0.3, y: 0.6 }, 'marble-2'), createMarble(2, { x: 0.6, y: 0.6 }, 'marble-3')] }, [
			{ type: 'upsertHits', marbleId: 'marble-1', hits: [{ id: 'hit-a', time: 1.01, pitch: 40, songId: song.id }] },
			{ type: 'upsertHits', marbleId: 'marble-2', hits: [{ id: 'hit-b', time: 1.5, pitch: 40, songId: song.id }] },
			{ type: 'upsertHits', marbleId: 'marble-3', hits: [{ id: 'hit-c', time: 1.5, pitch: 40, songId: song.id }] }
		]);
		const marble2 = project.marbles[1] ?? null;

		// Act
		const plan = partNoteHandOver(project, song, bass, [0, 1, 2], marble2);
		const none = partNoteHandOver(project, song, bass, [0, 1, 2], null);

		// Assert
		expect(plan.moving).toEqual([{ marbleId: 'marble-1', hitId: 'hit-a' }]);
		expect(plan.copies.map((hit) => hit.time)).toEqual([2]);
		expect(plan.dropping).toEqual([{ marbleId: 'marble-3', hitId: 'hit-c' }]);
		expect(plan.already).toBe(1);
		expect(none).toMatchObject({ copies: [], moving: [] });
		expect(none.dropping).toEqual([
			{ marbleId: 'marble-1', hitId: 'hit-a' },
			{ marbleId: 'marble-2', hitId: 'hit-b' },
			{ marbleId: 'marble-3', hitId: 'hit-c' }
		]);
	});

	it('should leave out notes that fall before 0, where the song is cut', () => {
		const { project, song } = splitProject(-0.6);
		const piano = song.parts?.[2];
		if (piano == null) throw new Error('No piano');
		const plan = partNoteHandOver(project, song, piano, piano.notes.map((_, index) => index), { id: 'new', hits: [] });
		expect(plan.copies).toHaveLength(14);
		expect(plan.copies[0]?.time).toBe(0.4);
	});

	it('should say what a hand-over did, moves and removals alike', () => {
		const bass = { kind: 'melodic' as const };
		expect(partHandOverNotice(bass, 'Marble 1', { played: 12, movedFrom: [], tooClose: 3, removedFrom: [] })).toBe('Marble 1 plays 12 notes · 3 skipped, too close to its notes');
		expect(partHandOverNotice(bass, 'Bass', { played: 12, movedFrom: ['Marble 1', 'Marble 1', 'Marble 1', 'Marble 1'], tooClose: 0, removedFrom: [] })).toBe('Bass plays 12 notes · 4 moved from Marble 1');
		expect(partHandOverNotice(bass, 'Bass', { played: 3, movedFrom: ['Marble 1', 'Marble 2'], tooClose: 0, removedFrom: [] })).toBe('Bass plays 3 notes · 2 moved from 2 marbles');
		expect(partHandOverNotice(bass, 'Marble 1', { played: 0, movedFrom: [], tooClose: 2, removedFrom: [] })).toBe('Marble 1 plays no new notes · 2 skipped, too close to its notes');
		expect(partHandOverNotice(bass, null, { played: 0, movedFrom: [], tooClose: 0, removedFrom: Array(5).fill('Marble 1') })).toBe('Removed 5 notes from Marble 1');
		expect(partHandOverNotice({ kind: 'drums' }, 'Drums', { played: 20, movedFrom: [], tooClose: 0, removedFrom: [] })).toBe('Drums plays 20 beats');
	});

	it("should name a part's next marble after it", () => {
		const { project } = splitProject(1);
		expect(partMarbleName(project, { name: 'Bass' })).toBe('Bass');
		expect(partMarbleName({ marbles: [{ ...createMarble(0, { x: 0, y: 0 }), name: 'Bass' }] }, { name: 'Bass' })).toBe('Bass 2');
	});

	it("should key a part's notes by song, part, time and pitch and find them again only as one part's", () => {
		// Prepare
		const { song } = splitProject(1);
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');
		const project = { songs: [song] };

		// Act
		const keys = partNoteKeys(song, bass, 1.4, 2.1);

		// Assert
		expect(keys).toEqual([toPartNoteKey(song.id, 'bass', { time: 0.5, pitch: 40 }), toPartNoteKey(song.id, 'bass', { time: 1, pitch: 40 })]);
		expect(parsePartNoteKey(keys[0] ?? '')).toEqual({ songId: song.id, partId: 'bass', time: 0.5, pitch: 40 });
		expect(parsePartNoteKey(toPartNoteKey(song.id, 'drums', { time: 0.25 }))).toEqual({ songId: song.id, partId: 'drums', time: 0.25 });
		expect(selectedPartNotes(project, keys)?.notes.map((item) => item.index)).toEqual([1, 2]);
		expect(selectedPartNotes(project, [...keys, toHitKey('marble-1', 'hit-a')])).toBeNull();
		expect(selectedPartNotes(project, [...keys, toPartNoteKey(song.id, 'piano', { time: 0, pitch: 72 })])).toBeNull();
		expect(selectedPartNotes(project, [toPartNoteKey(song.id, 'bass', { time: 0.25, pitch: 40 })])).toBeNull();
	});

	it('should trim the parts with their song: notes outside the trim are hidden and never handed over', () => {
		// Prepare: the recording plays from 0.6 to 1.2 s of its file
		const { song: whole } = splitProject(1);
		const song = { ...whole, trimStart: 0.6, trimEnd: 1.2 };
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');

		// Act
		const keys = partNoteKeys(song, bass);
		const plan = partNoteHandOver({ marbles: [] }, song, bass, [0, 1, 2, 3, 4], { id: 'marble-1', hits: [] });

		// Assert: of the bass notes at 0, 0.5, 1, 1.5 and 1.55 s of the file only the one at 1 s is inside
		expect(keys).toEqual([toPartNoteKey(song.id, 'bass', { time: 1, pitch: 40 })]);
		expect(plan.copies.map((hit) => hit.time)).toEqual([2]);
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
		expect(partNotesTakenBy(beating, song, drums).map((marble) => marble?.id ?? null).slice(0, 3)).toEqual([null, 'marble-1', null]);		// A note two marbles play, from old data or a note edited by hand, is the first marble's in marble order
		const twice = apply({ ...playing, marbles: [...playing.marbles, createMarble(1, { x: 0.3, y: 0.6 }, 'marble-2')] }, [{ type: 'upsertHits', marbleId: 'marble-2', hits: [{ id: 'hit-f', time: 1, pitch: 40, songId: song.id }] }]);
		expect(partNotesTakenBy(twice, song, bass)[0]?.id).toBe('marble-1');
	});

	it('should remove the parts with their notes in one edit, leaving marbles and Backing as they are', () => {
		// Prepare
		const { project, song } = splitProject(1);
		const bass = song.parts?.[1];
		if (bass == null) throw new Error('No bass');
		const given = apply(project, [{ type: 'upsertHits', marbleId: 'marble-1', hits: partNoteHandOver(project, song, bass, [0, 1, 2, 3, 4], project.marbles[0] ?? null).copies }]);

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
