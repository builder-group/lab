import { describe, expect, it } from 'vitest';
import { applyProjectCommands, type TProjectCommand } from './commands';
import { createProject } from './create-project';
import type { TDecor, TProject } from './schema';
import { anchoredAt, anchorLabel, resolveTime, timedShots, timedSpan, timesTurnedPlain, timesTurnedPlainNotice, withTimedField } from './timing';

function apply(project: TProject, commands: TProjectCommand[]): TProject {
	const [isOk, err, next] = applyProjectCommands(project, commands);
	if (!isOk) throw err;
	return next;
}

const decor = (id: string, timing: Pick<TDecor, 'in' | 'out'>): TDecor => ({ id, name: id, source: 'decor:star', position: { x: 0, y: 0 }, scale: 1, rotation: 0, ...timing });

/** A song from 1 s with one note at 2 s a marble plays and a Marker at 3 s, a star from the note to the Marker and a Shot at the Marker */
function timedProject(): TProject {
	const base = createProject({ id: 'timed', title: 'Timed' });
	const marbleId = base.marbles[0]?.id ?? '';
	return apply(base, [
		{ type: 'updateProject', patch: { length: 20 } },
		{ type: 'addSong', song: { id: 'song', name: 'Song', kind: 'midi', path: 'midi/song.mid', start: 1, backing: [{ id: 'backing-1', time: 4, songId: 'song' }] } },
		{ type: 'upsertHits', marbleId, hits: [{ id: 'note-1', time: 2, pitch: 60, songId: 'song' }] },
		{ type: 'addMarker', marker: { id: 'drop', name: 'Drop', time: 3, songId: 'song' } },
		{
			type: 'updateFilm',
			film: {
				decor: [decor('star', { in: { hitId: 'note-1' }, out: { markerId: 'drop', offset: 0.5 } }), decor('plain', { in: 1, out: 5 })],
				camera: { ...base.film.camera, shots: [{ id: 'late', time: 9, distance: 0.5 }, { id: 'at-drop', time: { markerId: 'drop' }, distance: 0.5 }] }
			}
		}
	]);
}

describe('resolveTime function', () => {
	it('should read seconds as they are and an anchor from its note or Marker', () => {
		const project = timedProject();

		expect(resolveTime(project, 4.2)).toBe(4.2);
		expect(resolveTime(project, { hitId: 'note-1' })).toBe(2);
		expect(resolveTime(project, { hitId: 'backing-1', offset: -0.5 })).toBe(3.5);
		expect(resolveTime(project, { markerId: 'drop', offset: 0.5 })).toBe(3.5);
		expect(resolveTime(project, { markerId: 'gone' })).toBeNull();
		expect(timedSpan(project, project.film.decor[0] ?? {})).toEqual({ start: 2, end: 3.5 });
		expect(timedSpan(project, {})).toEqual({ start: 0, end: 20 });
		expect(anchorLabel(project, { markerId: 'drop', offset: 0.2 }, String)).toBe('Drop + 0.20 s');
	});

	it('should take what is at a note or a Marker along when its song moves or its start is trimmed', () => {
		// Prepare
		const project = timedProject();

		// Act
		const moved = apply(project, [{ type: 'moveSong', songId: 'song', start: 3 }]);
		// A start trim that closes the gap it leaves: the song's cut start plays where the song began, its notes 0.425 s earlier
		const trimmed = apply(project, [{ type: 'trimSong', songId: 'song', start: 0.425, end: null }, { type: 'moveSong', songId: 'song', start: 0.575 }]);

		// Assert: the star and the Shot went with the song; the plain times stayed
		expect(timedSpan(moved, moved.film.decor[0] ?? {})).toEqual({ start: 4, end: 5.5 });
		expect(timedSpan(moved, moved.film.decor[1] ?? {})).toEqual({ start: 1, end: 5 });
		expect(timedShots(moved).map((shot) => [shot.id, shot.time])).toEqual([['at-drop', 5], ['late', 9]]);
		expect(moved.film.decor[0]?.in).toEqual({ hitId: 'note-1' });
		const note = trimmed.marbles[0]?.hits[0]?.time ?? 0;
		expect(note).toBeCloseTo(1.575);
		expect(timedSpan(trimmed, trimmed.film.decor[0] ?? {}).start).toBe(note);
	});

	it('should list Shots in time order by where their anchors stand now', () => {
		const project = timedProject();
		const later = apply(project, [{ type: 'updateMarker', markerId: 'drop', patch: { time: 12, songId: null } }]);

		expect(timedShots(project).map((shot) => shot.id)).toEqual(['at-drop', 'late']);
		expect(timedShots(later).map((shot) => shot.id)).toEqual(['late', 'at-drop']);
	});
});

describe('an anchor that goes', () => {
	it('should turn into the seconds it stood at, deleting nothing', () => {
		// Prepare
		const project = timedProject();
		const marbleId = project.marbles[0]?.id ?? '';

		// Act
		const withoutMarker = apply(project, [{ type: 'removeMarker', markerId: 'drop' }]);
		const withoutNote = apply(project, [{ type: 'removeHits', marbleId, hitIds: ['note-1'] }]);

		// Assert
		expect(withoutMarker.film.decor[0]).toMatchObject({ in: { hitId: 'note-1' }, out: 3.5 });
		expect(withoutMarker.film.camera.shots.find((shot) => shot.id === 'at-drop')?.time).toBe(3);
		expect(timesTurnedPlain(project, withoutMarker)).toEqual([{ name: 'star', field: 'Out', seconds: 3.5 }, { name: 'A Shot', field: 'Time', seconds: 3 }]);
		expect(timesTurnedPlainNotice(timesTurnedPlain(project, withoutNote), String)).toBe('star: In was at a note or Marker that is gone. It stays at 2.');
		expect(withoutNote.film.decor[0]).toMatchObject({ in: 2, out: { markerId: 'drop', offset: 0.5 } });
		expect(timesTurnedPlain(project, withoutNote)).toHaveLength(1);
		expect(timesTurnedPlain(project, project)).toEqual([]);
	});

	it('should keep an anchor whose note another marble takes over', () => {
		const project = timedProject();
		const second = apply(project, [{ type: 'addMarble', marble: { ...(project.marbles[0] as TProject['marbles'][number]), id: 'marble-b', name: 'B', hits: [] } }]);
		const assigned = apply(second, [{ type: 'assignHits', hitIds: ['note-1'], marbleId: 'marble-b' }]);

		expect(assigned.film.decor[0]?.in).toEqual({ hitId: 'note-1' });
		expect(timedSpan(assigned, assigned.film.decor[0] ?? {}).start).toBe(2);
	});

	it('should refuse a time at a note or Marker that was never there', () => {
		const project = timedProject();
		const [isOk, err] = applyProjectCommands(project, [{ type: 'updateFilm', film: { decor: [decor('lost', { in: { markerId: 'nowhere' } })] } }]);

		expect(isOk).toBe(false);
		expect(err?.message).toContain('Marker nowhere does not exist');
	});
});

describe('withTimedField function', () => {
	it('should set seconds, drop a time at the film\'s start or end, and refuse an Out before the In', () => {
		const project = timedProject();
		const plain = decor('plain', { in: 1, out: 5 });

		expect(withTimedField(project, plain, 'in', 2.5)).toMatchObject({ in: 2.5, out: 5 });
		expect(withTimedField(project, plain, 'in', 0)).toEqual(decor('plain', { out: 5 }));
		expect(withTimedField(project, plain, 'out', 60)).toEqual(decor('plain', { in: 1 }));
		expect(withTimedField(project, plain, 'out', 0.5)).toBeNull();
		expect(withTimedField(project, plain, 'out', { markerId: 'drop' })).toMatchObject({ out: { markerId: 'drop' } });
		expect(withTimedField(project, plain, 'out', { markerId: 'gone' })).toBeNull();
	});

	it('should keep an anchor when its time is typed, as an offset from it', () => {
		const project = timedProject();

		expect(anchoredAt(project, { markerId: 'drop', offset: 0.5 }, 3.2)).toEqual({ markerId: 'drop', offset: 0.2 });
		expect(anchoredAt(project, { markerId: 'drop', offset: 0.5 }, 3)).toEqual({ markerId: 'drop' });
		expect(anchoredAt(project, { hitId: 'gone' }, 7)).toBe(7);
	});
});
