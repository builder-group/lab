import { beforeAll, describe, expect, it } from 'vitest';
import { applyProjectCommands, timedShots, timedSpan, type THit, type TProject } from '@/modules/project';
import { loadFixture } from '@/modules/project/test-helpers';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import { answerEdit } from './edit-rule';
import { HIT_DRIFT } from '@/modules/simulation/types';
import { moveSongCommands, trimSongCommands } from './move-song';
import { NO_BLENDER_OBJECTS, checkRun } from './export-preflight';


const allHits = (project: TProject): THit[] => project.marbles.flatMap((marble) => marble.hits);

describe('moving a song on a built project', () => {
	let simulator: TSimulator;

	beforeAll(async () => {
		simulator = await createSimulator();
	});

	function moved(from: TProject, songId: string, start: number): TProject {
		const [isOk, error, next] = applyProjectCommands(from, moveSongCommands(from, simulator.simulate(from), songId, start));
		if (!isOk) throw error;
		return next;
	}

	/**
	 * What's wrong with the run, less Decor beside a path, which is a look. A move keeps the fixture's own
	 * (`fixtures.e2e.test.ts` names them) and adds none.
	 */
	function runProblems(project: TProject): string[] {
		return checkRun(project, simulator.simulate(project), NO_BLENDER_OBJECTS)
			.issues.filter((issue) => issue.kind !== 'decor' && issue.kind !== 'opening')
			.map((issue) => issue.title);
	}

	function expectAllOnTime(project: TProject): void {
		const { hits } = simulator.simulate(project);
		expect(hits).toHaveLength(allHits(project).length);
		for (const hit of hits) {
			expect(hit.status, hit.hitId).toBe('onTime');
			expect(Math.abs(hit.error ?? Infinity)).toBeLessThanOrEqual(HIT_DRIFT);
		}
	}

	it('should keep Jingle Bells on time, its tied hits shifted and its pieces following', () => {
		const project = loadFixture('jingle-bells');
		const song = project.songs[0];
		if (song == null) throw new Error('Jingle Bells has a song');
		expectAllOnTime(project);

		const later = moved(project, song.id, song.start + 0.75);

		// Nothing is left to settle: the pieces stay where they are and the marbles start later
		expect(answerEdit(simulator, { before: project, after: later }).absorbedBy).toEqual([]);
		const before = new Map(allHits(project).map((hit) => [hit.id, hit.time]));
		for (const hit of allHits(later)) expect(hit.time).toBeCloseTo((before.get(hit.id) ?? 0) + 0.75, 5);
		// The Chorus Marker is tied to the song and moves with its notes; the Outro is the film's own and stays
		expect(later.markers.map((marker) => [marker.name, marker.time])).toEqual([
			['Chorus', 9.75],
			['Outro', 25]
		]);
		expectAllOnTime(later);
		expect(runProblems(later)).toEqual(runProblems(project));
	}, 120_000);

	it('should take Decor and a Shot timed to a note or a Marker along when the song moves or its start is trimmed', () => {
		// Prepare: a star from the melody's tenth note to a second after the Chorus, a Shot at the Chorus, and a star in plain seconds
		const base = loadFixture('jingle-bells');
		const song = base.songs[0];
		const note = base.marbles[0]?.hits[9];
		const chorus = base.markers.find((marker) => marker.name === 'Chorus');
		if (song == null || note == null || chorus == null) throw new Error('Jingle Bells has a song, notes and a Chorus Marker');
		const star = { name: 'Star', source: 'decor:star', position: { x: 0, y: 0 }, scale: 1, rotation: 0 };
		const [isTimed, timedErr, project] = applyProjectCommands(base, [
			{
				type: 'updateFilm',
				film: {
					decor: [...base.film.decor, { ...star, id: 'anchored', in: { hitId: note.id }, out: { markerId: chorus.id, offset: 1 } }, { ...star, id: 'plain', in: 2, out: 6 }],
					camera: { ...base.film.camera, shots: [...base.film.camera.shots, { id: 'at-chorus', time: { markerId: chorus.id }, distance: 0.4, hold: 2 }] }
				}
			}
		]);
		if (!isTimed) throw timedErr;
		const span = (from: TProject, id: string): { start: number; end: number } => timedSpan(from, from.film.decor.find((item) => item.id === id) ?? {});
		const shot = (from: TProject): number | undefined => timedShots(from).find((item) => item.id === 'at-chorus')?.time;
		expect(span(project, 'anchored')).toEqual({ start: note.time, end: chorus.time + 1 });

		// Act
		const later = moved(project, song.id, song.start + 0.75);
		const [isTrimmed, trimmedErr, trimmed] = applyProjectCommands(project, trimSongCommands(project, simulator.simulate(project), song.id, { start: 0.425, end: null }));
		if (!isTrimmed) throw trimmedErr;

		// Assert: what is at a song moment stays at it; plain seconds stay put
		expect(span(later, 'anchored').start).toBeCloseTo(note.time + 0.75, 5);
		expect(span(later, 'anchored').end).toBeCloseTo(chorus.time + 1.75, 5);
		expect(shot(later)).toBeCloseTo(chorus.time + 0.75, 5);
		expect(span(later, 'plain')).toEqual({ start: 2, end: 6 });
		const shift = (trimmed.marbles[0]?.hits[9]?.time ?? 0) - note.time;
		expect(shift).toBeCloseTo(-0.425, 2);
		expect(span(trimmed, 'anchored').start).toBeCloseTo(note.time + shift, 5);
		expect(shot(trimmed)).toBeCloseTo(chorus.time + shift, 5);
		expect(span(trimmed, 'plain')).toEqual({ start: 2, end: 6 });
	}, 120_000);

	it('should keep Jingle Bells on time for a move on the drag grid that a plain run does not survive', () => {
		const project = loadFixture('jingle-bells');
		const song = project.songs[0];
		if (song == null) throw new Error('Jingle Bells has a song');

		// The length stays with a move, so the film is lengthened by hand to hold the song
		const moves = moved(project, song.id, song.start + 7.325);
		const later = { ...moves, length: moves.length + 7.325 };

		expectAllOnTime(later);
		expect(runProblems(later)).toEqual(runProblems(project));
	}, 120_000);

	it('should stay on time for a move that is no whole number of physics steps, and come back when moved back', () => {
		const project = loadFixture('tap-along');
		const song = project.songs[0];
		if (song == null) throw new Error('Tap Along has a song');

		const later = moved(project, song.id, song.start + 0.3337);
		expectAllOnTime(later);

		const back = moved(later, song.id, song.start);
		expect(allHits(back).map((hit) => hit.time)).toEqual(allHits(project).map((hit) => hit.time));
	}, 60_000);
});
