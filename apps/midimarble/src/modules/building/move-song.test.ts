import { describe, expect, it } from 'vitest';
import { applyProjectCommands, createMarble, createProject, notesOutsideSong, type THit, type TProject } from '@/modules/project';
import { lastHitTime } from '@/modules/music';
import { moveSongCommands, trimSongCommands } from './move-song';

const tied = (id: string, time: number): THit => ({ id, time, pitch: 60, songId: 'song' });

function project(hits: THit[], length: number): TProject {
	return {
		...createProject({ title: 'Move' }),
		length,
		songs: [{ id: 'song', name: 'Song.mid', kind: 'midi', path: 'song.mid', start: 1, backing: [] }],
		marbles: [{ ...createMarble(0, { x: 0, y: 0 }, 'melody'), start: { position: { x: 0, y: 0 }, time: 0.5 }, hits }]
	};
}

function moved(from: TProject, start: number): TProject {
	const [isOk, error, next] = applyProjectCommands(from, moveSongCommands(from, null, 'song', start));
	if (!isOk) throw error;
	return next;
}

describe('moveSongCommands function', () => {
	it('should leave the length, whatever it followed: an edit never changes it', () => {
		expect(moved(project([tied('a', 2)], 2.4), 3).length).toBe(2.4);
		expect(moved(project([tied('a', 2)], 30), 3).length).toBe(30);
		expect(moved(project([tied('a', 2)], 12), 3).length).toBe(12);
		expect(moved(project([tied('a', 2)], 12), 20).length).toBe(12);
	});
});

describe('trimSongCommands function', () => {
	// The MIDI file's 0 at 1 s: Melody plays it at 2, 3 and 4 s (1, 2 and 3 s into the file) and Backing at 2.5 s, held 2 s.
	// Melody's run is stored as hand-overs, which a move takes along
	function song(): TProject {
		const base = project([tied('a', 2), tied('b', 3), tied('c', 4)], 5);
		const handOver = { position: { x: 0, y: 0 }, origin: { x: 0, y: 0 }, velocity: { x: 0, y: -1 }, rotation: [1, 0] as [number, number], spin: 0 };
		const [melody] = base.marbles;
		if (melody == null) throw new Error('No marble');
		return {
			...base,
			songs: base.songs.map((item) => ({ ...item, backing: [{ id: 'x', time: 2.5, pitch: 48, duration: 2 }] })),
			marbles: [{ ...melody, handOvers: [{ ...handOver, step: 480 }, { ...handOver, step: 720 }] }]
		};
	}

	function trimmed(from: TProject, trim: { start: number | null; end: number | null }): TProject {
		const [isOk, error, next] = applyProjectCommands(from, trimSongCommands(from, null, 'song', trim));
		if (!isOk) throw error;
		return next;
	}

	it('should ripple a start trim as Moving a song does: the song, its Backing, its tied notes and the release move together', () => {
		// Act: the song now plays from 2 s into the file
		const next = trimmed(song(), { start: 2, end: null });

		// Assert: what plays still begins at 2 s, where the song began, so everything tied moved 1 s earlier on whole steps
		const [melody] = next.marbles;
		expect(next.songs[0]).toMatchObject({ start: 0, trimStart: 2 });
		expect(next.songs[0]?.trimEnd).toBeUndefined();
		expect(melody?.hits.map((hit) => hit.time)).toEqual([1, 2, 3]);
		expect(next.songs[0]?.backing.map((hit) => hit.time)).toEqual([1.5]);
		expect(melody?.start.time).toBe(-0.5);
		expect(melody?.handOvers?.map((handOver) => handOver.step)).toEqual([240, 480]);
		// The note and the Backing cut off are kept, outside the song
		expect(notesOutsideSong(next, 'song')).toEqual([{ marbleId: 'melody', hits: [tied('a', 1)] }]);
	});

	it('should stop the song earlier with an end trim and move nothing', () => {
		const next = trimmed(song(), { start: null, end: 2.5 });
		expect(next.songs[0]).toMatchObject({ start: 1, trimEnd: 2.5 });
		expect(next.marbles[0]?.hits.map((hit) => hit.time)).toEqual([2, 3, 4]);
		expect(notesOutsideSong(next, 'song')[0]?.hits.map((hit) => hit.id)).toEqual(['c']);
	});

	it('should bring back what an edge hid when it is dragged out again, to the bit', () => {
		const before = song();
		const cut = trimmed(trimmed(before, { start: 2, end: null }), { start: 2, end: 2.5 });
		const back = trimmed(cut, { start: null, end: null });
		expect({ ...back, revision: 0 }).toEqual({ ...before, revision: 0 });
	});

	it('should keep the trim inside the file and at least half a second long', () => {
		// Past the file's last note's end and before its first are the file's own edges: no trim
		expect(trimSongCommands(song(), null, 'song', { start: -4, end: 99 })).toEqual([]);
		// An end too close to the start makes room after it
		const next = trimmed(song(), { start: 2.4, end: 2.6 });
		expect(next.songs[0]).toMatchObject({ trimStart: 2.4, trimEnd: 2.9 });
	});

	it('should fit the film to the trimmed song: Fit to Song reads only the notes it plays', () => {
		expect(lastHitTime(song())).toBe(4);
		expect(lastHitTime(trimmed(song(), { start: null, end: 2.5 }))).toBe(3);
	});

	it('should ripple a Marker tied to the song with its notes, and bring it back when the edge goes out again', () => {
		const before = withMarkers(song());
		const cut = trimmed(before, { start: 2, end: null });
		expect(markerTimes(cut)).toEqual({ drop: 2, intro: 0.5, own: 1.5 });
		const back = trimmed(cut, { start: null, end: null });
		expect({ ...back, revision: 0 }).toEqual({ ...before, revision: 0 });
	});
});

/** Drop tied at 3 s with the note there, Intro tied before 0 of the trim at 1.5 s, and an untied Marker at 1.5 s */
function withMarkers(from: TProject): TProject {
	const [isOk, error, next] = applyProjectCommands(from, [
		{ type: 'addMarker', marker: { id: 'drop', name: 'Drop', time: 3, songId: 'song' } },
		{ type: 'addMarker', marker: { id: 'intro', name: 'Intro', time: 1.5, songId: 'song' } },
		{ type: 'addMarker', marker: { id: 'own', name: 'Own', time: 1.5 } }
	]);
	if (!isOk) throw error;
	return next;
}

function markerTimes(from: TProject): Record<string, number> {
	return Object.fromEntries(from.markers.map((marker) => [marker.id, marker.time]));
}

describe('Markers', () => {
	it('should move a Marker tied to a song exactly as its tied notes, and leave an untied one at its time', () => {
		const next = moved(withMarkers(project([tied('a', 3)], 12)), 3);
		expect(next.marbles[0]?.hits[0]?.time).toBe(5);
		expect(markerTimes(next)).toEqual({ drop: 5, intro: 3.5, own: 1.5 });
		// In time order
		expect(next.markers.map((marker) => marker.id)).toEqual(['own', 'intro', 'drop']);
	});

	it('should keep Markers when their song goes, untied, at their time', () => {
		const [isOk, error, next] = applyProjectCommands(withMarkers(project([], 12)), [{ type: 'removeSong', songId: 'song' }]);
		if (!isOk) throw error;
		expect(next.markers.every((marker) => marker.songId == null)).toBe(true);
		expect(markerTimes(next)).toEqual({ drop: 3, intro: 1.5, own: 1.5 });
	});

	it('should refuse a Marker before 0:00 or tied to a song that does not exist', () => {
		const from = project([], 12);
		expect(applyProjectCommands(from, [{ type: 'addMarker', marker: { id: 'm', name: 'Early', time: -1 } }])[0]).toBe(false);
		expect(applyProjectCommands(from, [{ type: 'addMarker', marker: { id: 'm', name: 'Lost', time: 1, songId: 'gone' } }])[0]).toBe(false);
		expect(applyProjectCommands(from, [{ type: 'removeMarker', markerId: 'm' }])[0]).toBe(false);
	});
});
