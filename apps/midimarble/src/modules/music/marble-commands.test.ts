import { describe, expect, it } from 'vitest';
import { applyProjectCommands, createProject, type TPiece, type TProject, backingOf, backingSong } from '@/modules/project';
import { createImportCommands, DEFAULT_PROJECT_END, filmTail, BOWL_TAIL, BOWL_TAIL_MAX, BOWL_TAIL_MIN, bowlTail, IMPORT_RELEASE_LEAD, isAutoEnd, lastPlayingMarbles, notesPastEnd, SONG_TAIL } from './marble-commands';
import type { TMidiNote } from './midi';

function note(time: number, pitch: number): TMidiNote {
	return { time, pitch, duration: 0.2, velocity: 0.8 };
}

describe('createImportCommands', () => {
	it('should fit the film to a song longer than a person can type', () => {
		const project = createProject({ id: 'long', title: 'Long' });
		const commands = createImportCommands(project, { marbles: [[note(2 * 3600, 60)]] });
		const [isOk, , imported] = applyProjectCommands(project, commands);
		expect(isOk).toBe(true);
		expect(imported?.length).toBeGreaterThan(2 * 3600);
	});

	it('should leave the length of a project with notes, so notes past it are said instead', () => {
		const project = createProject({ id: 'beside', title: 'Beside' });
		const [isFirstOk, firstErr, first] = applyProjectCommands(project, createImportCommands(project, { marbles: [[note(0.5, 60), note(3, 62)]] }));
		if (!isFirstOk) throw firstErr;
		const [isOk, err, beside] = applyProjectCommands(first, createImportCommands(first, { marbles: [[note(8, 60)]] }));
		if (!isOk) throw err;

		expect(first.length).toBe(3.4);
		expect(beside.length).toBe(3.4);
		expect(notesPastEnd(beside)).toBe(1);
	});

	it('releases each marble a short lead before its first note', () => {
		const project = createProject({ id: 'import', title: 'Import' });
		const commands = createImportCommands(project, { marbles: [[note(2, 60), note(2.5, 62)], [note(0.1, 48)]] });
		const [isApplied, applyErr, next] = applyProjectCommands(project, commands);
		if (!isApplied) throw applyErr;
		const releases = next.marbles.map((marble) => marble.start.time);

		expect(releases).toHaveLength(2);
		expect(releases[0]).toBeCloseTo(2 - IMPORT_RELEASE_LEAD, 6);
		// A note earlier than the lead keeps the release at the start
		expect(releases[1]).toBe(0);
	});

	it('should keep every note, with the notes no marble plays in Backing', () => {
		const project = createProject({ id: 'import', title: 'Import' });
		const commands = createImportCommands(project, { marbles: [[note(1, 60)]], backing: [note(1, 55), note(1.1, 52)], backingInstrument: 0 });
		const [isApplied, applyErr, next] = applyProjectCommands(project, commands);
		if (!isApplied) throw applyErr;

		expect(next.marbles[0]?.hits.map((hit) => hit.duration)).toEqual([0.2]);
		expect(backingOf(next).map((hit) => hit.pitch)).toEqual([55, 52]);
		expect(backingSong(next)?.backingSound).toBe(0);
	});
});

describe('film length', () => {
	function tapped(times: number[], end = DEFAULT_PROJECT_END): TProject {
		const project = createProject({ id: 'tap', title: 'Tap' });
		const marble = project.marbles[0];
		if (marble != null) marble.hits = times.map((time, index) => ({ id: `h${index}`, time }));
		return { ...project, length: end };
	}

	it('starts from the length of a new project', () => {
		expect(createProject().length).toBe(DEFAULT_PROJECT_END);
	});

	it('tells a length left as the song set it from one the user set', () => {
		expect(isAutoEnd(tapped([0.2]))).toBe(true);
		expect(isAutoEnd(tapped([1, 3.6], 4))).toBe(true);
		expect(isAutoEnd(tapped([1, 3.6], 20))).toBe(false);
	});

});

describe('bowlTail', () => {
	it('should end 0.1 s after the marble leaves the frame, within its bounds', () => {
		expect(bowlTail(1)).toBe(1.1);
		expect(bowlTail(0.2)).toBe(BOWL_TAIL_MIN);
		expect(bowlTail(1.71)).toBe(BOWL_TAIL_MAX);
		expect(bowlTail(Number.POSITIVE_INFINITY)).toBe(BOWL_TAIL_MAX);
		expect(bowlTail(null)).toBe(BOWL_TAIL);
	});
});

describe('filmTail', () => {
	function withMarbles(times: number[][], bowls: string[] = [], end = 4): TProject {
		const project = createProject({ id: 'bowl', title: 'Bowl' });
		const marbles = times.map((hits, index) => ({ ...(project.marbles[0] as TProject['marbles'][number]), id: `marble-${index}`, hits: hits.map((time, hit) => ({ id: `h${index}-${hit}`, time })) }));
		const pieces = bowls.map((marbleId): TPiece => ({ id: `bowl-${marbleId}`, type: 'bowl', params: {}, angle: 0, place: { kind: 'follows', marbleId, hitId: 'h0-0' } }));
		return { ...project, length: end, marbles, track: { ...project.track, pieces: [...project.track.pieces, ...pieces] } };
	}

	it('runs the Bowl tail only when every marble that plays last has a Bowl', () => {
		expect(lastPlayingMarbles(withMarbles([[1, 3], [2.5]]))).toEqual(['marble-0', 'marble-1']);
		expect(lastPlayingMarbles(withMarbles([[1, 6], [2.5]]))).toEqual(['marble-0']);
		expect(filmTail(withMarbles([[1, 3], [2.5]], ['marble-0']))).toBe(SONG_TAIL);
		expect(filmTail(withMarbles([[1, 3], [2.5]], ['marble-0', 'marble-1']))).toBe(BOWL_TAIL);
		expect(filmTail(withMarbles([[1, 6], [2.5]], ['marble-0']))).toBe(BOWL_TAIL);
	});

	it('counts a measured Bowl tail as following the song', () => {
		expect(isAutoEnd(withMarbles([[1, 3.6]], ['marble-0'], 4.8))).toBe(true);
		expect(isAutoEnd(withMarbles([[1, 3.6]], ['marble-0'], 4.7))).toBe(true);
		expect(isAutoEnd(withMarbles([[1, 3.6]], [], 4.7))).toBe(false);
	});
});
