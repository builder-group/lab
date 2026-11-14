import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expandCommands } from '@/modules/mcp/project-commands';
import { createImportCommands } from '@/modules/music';
import { applyProjectCommands, createProject, type TPiece, type TProject, type TProjectCommand, tieOf } from '@/modules/project';
import { loadFixture } from '@/modules/project/test-helpers';
import { createSimulator, hitPlace, type TSimulator } from '@/modules/simulation';
import { type TAutoPlaceAnswer } from './worker-protocol';
import { buildTrack, localBuildDeps, stallWhy, withoutPiecesAfter, withSkinsOf } from './build-track';
import { findLongGaps } from './long-gap';

const MINUTES = 60_000;
let simulator: TSimulator;

beforeAll(async () => {
	simulator = await createSimulator();
});
afterAll(() => simulator.dispose());

function fromHitTimes(marbles: number[][]): TProject {
	const project = createProject({ id: 'build', title: 'Build' });
	const notes = marbles.map((times) => times.map((time, index) => ({ time, duration: 0.2, midi: 60 + (index % 12), velocity: 0.8, id: `note-${index}` })));
	const [isOk, error, applied] = applyProjectCommands(project, createImportCommands(project, { marbles: notes as never }));
	if (!isOk) throw error;
	return applied;
}

function bareFixture(name: string): TProject {
	const project = loadFixture(name);
	return { ...project, track: { ...project.track, pieces: [] } };
}

/** The same project with other hit IDs, as another import would give it */
function withHitIds(project: TProject, order: 'marble 0 sorts first' | 'last marble sorts first'): TProject {
	const count = project.marbles.length;
	const marbles = project.marbles.map((marble, marbleIndex) => ({
		...marble,
		hits: marble.hits.map((hit, hitIndex) => ({ ...hit, id: `hit-${order === 'marble 0 sorts first' ? marbleIndex : count - marbleIndex}-${String(hitIndex).padStart(3, '0')}` }))
	}));
	return { ...project, marbles };
}

function piecesByOrder(project: TProject): string[] {
	const order = new Map(project.marbles.flatMap((marble) => marble.hits).map((hit, index) => [hit.id, index]));
	return project.track.pieces.map(({ id: _id, name: _name, ...rest }) => {
		const link = tieOf(rest);
		return JSON.stringify({ ...rest, place: link == null ? rest.place : { ...link, hitId: order.get(link.hitId) } });
	});
}

function piecesOf(project: TProject): string[] {
	const marbles = project.marbles.map(({ radius, start }) => JSON.stringify({ radius, start }));
	return [...marbles, ...project.track.pieces.map(({ id: _id, name: _name, ...rest }) => JSON.stringify(rest))];
}

describe('buildTrack function', () => {
	it('gives the same track every time, from a fresh or a used simulator', async () => {
		const project = fromHitTimes([[0.92, 1.37, 1.91, 2.28, 2.95, 3.31]]);
		const first = await buildTrack(project, localBuildDeps(simulator));
		const again = await buildTrack(project, localBuildDeps(simulator));
		const fresh = await createSimulator();
		const third = await buildTrack(project, localBuildDeps(fresh));
		fresh.dispose();
		expect(piecesOf(again.project)).toEqual(piecesOf(first.project));
		expect(piecesOf(third.project)).toEqual(piecesOf(first.project));
	}, MINUTES);

	it('gives the same track whatever the random IDs, when hits of two marbles coincide', async () => {
		const project = fromHitTimes([[1, 1.5, 2, 2.5], [1, 1.5, 2, 2.5]]);
		const first = await buildTrack(withHitIds(project, 'marble 0 sorts first'), localBuildDeps(simulator));
		const second = await buildTrack(withHitIds(project, 'last marble sorts first'), localBuildDeps(simulator));
		expect(piecesByOrder(second.project)).toEqual(piecesByOrder(first.project));
	}, MINUTES);

	it('keeps the pieces already placed and builds the rest', async () => {
		const project = fromHitTimes([Array.from({ length: 10 }, (_, index) => 1 + index * 0.5)]);
		const marble = project.marbles[0];
		const first = marble?.hits[0];
		if (marble == null || first == null) throw new Error('No hit');
		const { piece: mine, angle } = localBuildDeps(simulator).autoPlace({ project, marbleId: marble.id, hitId: first.id, type: 'platform', pieceId: 'mine' }) as TAutoPlaceAnswer;
		const [isOk, error, placed] = applyProjectCommands(project, [{ type: 'addPiece', piece: mine }]);
		if (!isOk) throw error;
		const outcome = await buildTrack(placed, localBuildDeps(simulator));
		expect(outcome.attention).toEqual([]);
		expect(outcome.turned).toEqual([]);
		expect(outcome.releaseShift).toBe(0);
		expect(outcome.project.track.pieces.find((piece) => piece.id === 'mine')?.angle).toBe(angle);
	}, MINUTES);

	it('finishes the rest and names a hit no platform can play', async () => {
		// The first note comes before the marble can have fallen at all
		const project = fromHitTimes([[0.005, 1, 1.5, 2, 2.5, 3]]);
		project.marbles = project.marbles.map((marble) => ({ ...marble, start: { ...marble.start, time: 0 } }));
		const outcome = await buildTrack(project, localBuildDeps(simulator));
		expect(outcome.attention.map((hit) => hit.index)).toEqual([0]);
		expect(outcome.result.hits.filter((hit) => hit.status === 'onTime')).toHaveLength(5);
	}, MINUTES);

	it('stops searching at its limit and still ends, with every hit it could not place named', async () => {
		// Prepare: no search ever finds anything, the worst a song can do
		const project = fromHitTimes([Array.from({ length: 12 }, (_, index) => 1 + index * 0.5)]);
		let searches = 0;
		const refuse = (): never => {
			searches++;
			throw new Error('Nothing fits');
		};

		// Act
		const outcome = await buildTrack(project, { ...localBuildDeps(simulator), autoPlace: refuse, gapPiece: refuse });

		// Assert: 6 per hit to look for a clean run, 2 to go on past it, then one Auto place for each hit left
		expect(searches).toBeLessThanOrEqual(12 * 12);
		expect(outcome.isStopped).toBe(false);
		expect(outcome.result.hits).toHaveLength(12);
		expect(outcome.result.hits.filter((hit) => hit.status === 'onTime').length + outcome.attention.length).toBe(12);
	}, MINUTES);

	it('sends its steps to commit, so they replay to the same project', async () => {
		const project = fromHitTimes([Array.from({ length: 8 }, (_, index) => 1 + index * 0.5)]);
		let shown = project;
		const outcome = await buildTrack(project, {
			...localBuildDeps(simulator),
			commit: (commands: TProjectCommand[]) => {
				const [isOk, error, applied] = applyProjectCommands(shown, commands);
				if (!isOk) throw error;
				shown = applied;
				return true;
			}
		});
		expect(piecesOf(shown)).toEqual(piecesOf(outcome.project));
		// Its Patterns land with their pieces
		expect(outcome.project.track.groups.some((group) => group.pattern != null)).toBe(true);
		expect(shown.track.groups).toEqual(outcome.project.track.groups);
	}, MINUTES);

	it('stops between steps and keeps what it built', async () => {
		const project = bareFixture('zigzag');
		let steps = 0;
		const outcome = await buildTrack(project, {
			...localBuildDeps(simulator),
			commit: () => {
				steps++;
				return true;
			},
			isCanceled: () => steps >= 1
		});
		expect(outcome.isStopped).toBe(true);
		expect(outcome.project.track.pieces.length).toBeGreaterThan(0);
		expect(outcome.attention.length).toBeGreaterThan(0);
	});

	it('stops when no new note comes for 30 s, keeps what it built and names the note and why', async () => {
		const project = fromHitTimes([[0.92, 1.37, 1.91, 2.28, 2.95, 3.31]]);
		const { pattern: _pattern, ...local } = localBuildDeps(simulator);
		// Each search after the second takes 31 s on this clock and finds nothing
		const now = performance.now.bind(performance);
		let lost = 0;
		let asked = 0;
		const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + lost);
		try {
			const outcome = await buildTrack(project, {
				...local,
				autoPlace: (request) => {
					asked++;
					if (asked <= 2) return local.autoPlace(request);
					lost += 31_000;
					throw new Error('no angle passes');
				}
			});
			const stall = outcome.stall;
			expect(outcome.isStopped).toBe(true);
			expect(stall).not.toBeNull();
			expect(outcome.project.track.pieces.some((piece) => tieOf(piece)?.hitId === project.marbles[0]?.hits[0]?.id)).toBe(true);
			expect(outcome.attention[0]?.hitId).toBe(stall?.hitId);
			expect(stall?.why).toBe('No angle passes');
		} finally {
			clock.mockRestore();
		}
	}, MINUTES);
});

describe('Rebuild From Here', () => {
	const song = (): TProject => fromHitTimes([Array.from({ length: 14 }, (_, index) => 1 + index * 0.5)]);

	it('should keep everything up to the hit and build the rest again, as one undo step', async () => {
		const built = await buildTrack(song(), localBuildDeps(simulator));
		const marble = built.project.marbles[0];
		const hit = marble?.hits[5];
		if (marble == null || hit == null) throw new Error('No hit');
		// The person turns the platform of that hit, which steers what comes after it
		const mine = built.project.track.pieces.find((piece) => tieOf(piece)?.hitId === hit.id);
		if (mine == null || tieOf(mine) == null) throw new Error('No platform');
		mine.angle -= 0.05;
		const before = built.project.track.pieces.filter((piece) => {
			const link = tieOf(piece);
			return link != null && (marble.hits.find((item) => item.id === link.hitId)?.time ?? Infinity) <= hit.time;
		});
		let shown = built.project;
		const outcome = await buildTrack(built.project, {
			...localBuildDeps(simulator),
			commit: (commands: TProjectCommand[]) => {
				const [isOk, error, applied] = applyProjectCommands(shown, commands);
				if (!isOk) throw error;
				shown = applied;
				return true;
			}
		}, { from: { marbleId: marble.id, hitId: hit.id } });
		expect(outcome.turned).toEqual([]);
		expect(outcome.releaseShift).toBe(0);
		for (const piece of before) {
			const kept = outcome.project.track.pieces.find((item) => item.id === piece.id);
			expect(tieOf(kept)).toEqual(tieOf(piece));
			expect(kept?.angle).toBe(piece.angle);
		}
		expect(outcome.attention).toEqual([]);
		expect(piecesOf(shown)).toEqual(piecesOf(outcome.project));
		// A second go gives the same track
		const again = await buildTrack(built.project, localBuildDeps(simulator), { from: { marbleId: marble.id, hitId: hit.id } });
		expect(piecesOf(again.project)).toEqual(piecesOf(outcome.project));
	}, 2 * MINUTES);

	it('should cut every marble at the same time, with a gap piece that reaches past it', () => {
		const project = fromHitTimes([[1, 1.5, 3, 3.5], [1.2, 1.7, 3.2]]);
		const [marbleA, marbleB] = project.marbles;
		const hitOf = (index: number, marble = marbleA) => marble?.hits[index]?.id ?? '';
		const tied = (id: string, type: string, marbleId: string, hitId: string): TPiece => ({ id, type, params: {}, angle: 0, place: hitPlace(type, marbleId, hitId) });
		const kept = { ...project, track: { ...project.track, pieces: [...project.track.pieces, tied('a1', 'platform', marbleA?.id ?? '', hitOf(0)), tied('a2', 'platform', marbleA?.id ?? '', hitOf(1)), tied('bridge', 'rail', marbleA?.id ?? '', hitOf(1)), tied('a3', 'platform', marbleA?.id ?? '', hitOf(2)), tied('b1', 'platform', marbleB?.id ?? '', hitOf(0, marbleB)), tied('b2', 'platform', marbleB?.id ?? '', hitOf(1, marbleB))] } };
		const ids = withoutPiecesAfter(kept, { marbleId: marbleA?.id ?? '', hitId: hitOf(1) }).track.pieces.map((piece) => piece.id);
		expect(ids).toEqual(['a1', 'a2', 'b1']);
	});
});

describe('withSkinsOf function', () => {
	it('should give the new piece on a note the skin and the following Decor of the piece that played it', () => {
		const project = fromHitTimes([[1, 1.5]]);
		const marble = project.marbles[0];
		const platform = (id: string, hitIndex: number): TPiece => ({ id, name: id, type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId: marble?.id ?? '', hitId: marble?.hits[hitIndex]?.id ?? '', contactAt: 0.5 } });
		const star = (id: string, pieceId: string) => ({ id, name: id, source: 'decor:star', follows: { kind: 'piece' as const, id: pieceId }, position: { x: 0.01, y: 0.02 }, scale: 1, rotation: 0 });
		const [isOk, error, was] = applyProjectCommands(project, [
			{ type: 'addPiece', piece: platform('kept', 0) },
			{ type: 'addPiece', piece: platform('old', 1) },
			{ type: 'setSkin', target: { kind: 'piece', id: 'old' }, skin: { assetId: 'platform:gold' } },
			{ type: 'updateFilm', film: { decor: [star('on-kept', 'kept'), star('on-old', 'old')], decorGroups: [{ id: 'stars', name: 'Stars', decorIds: ['on-old'] }] } }
		]);
		if (!isOk) throw error;
		// Rebuild From Here takes the piece away, and its Decor with it, and builds a new one on the note
		const cut = withoutPiecesAfter(was, { marbleId: marble?.id ?? '', hitId: marble?.hits[0]?.id ?? '' });
		expect(cut.film.decor.map((item) => item.id)).toEqual(['on-kept']);
		const built = { ...cut, track: { ...cut.track, pieces: [...cut.track.pieces, platform('new', 1)] } };

		const dressed = withSkinsOf(was, built);
		expect(dressed.film.skins).toEqual([{ target: { kind: 'piece', id: 'new' }, skin: { assetId: 'platform:gold' } }]);
		expect(dressed.film.decor).toEqual([star('on-kept', 'kept'), star('on-old', 'new')]);
		expect(dressed.film.decorGroups).toEqual([{ id: 'stars', name: 'Stars', decorIds: ['on-old'] }]);
	});
});

describe('gap pieces', () => {
	const gappy = (): TProject => fromHitTimes([[1, 1.5, 2, 3, 3.5, 4, 5, 5.5, 6]]);

	it('should build through long gaps whichever piece it is asked to try first', async () => {
		for (const gapPiece of ['rail', 'switchback'] as const) {
			const outcome = await buildTrack(gappy(), localBuildDeps(simulator), { gapPiece });
			expect(outcome.attention).toEqual([]);
			for (const gap of findLongGaps(outcome.project, outcome.project.marbles[0]?.id ?? '')) expect(gap.bridgedBy).not.toBeNull();
		}
	}, 2 * MINUTES);
});

describe('a chosen gap piece', () => {
	it('should bridge the gap when placed with project.execute, and stay through Build Track', async () => {
		const project = fromHitTimes([[1, 1.5, 2, 3, 3.5, 4]]);
		const marble = project.marbles[0];
		const from = marble?.hits[2];
		if (marble == null || from == null) throw new Error('No hit');
		// The platforms up to the gap, then the rail a person or an agent picked
		let current = project;
		for (const hit of marble.hits.slice(0, 3)) {
			const placed = localBuildDeps(simulator).autoPlace({ project: current, marbleId: marble.id, hitId: hit.id, type: 'platform', pieceId: `mine-${hit.id}` }) as TAutoPlaceAnswer;
			const [isOk, error, applied] = applyProjectCommands(current, [{ type: 'addPiece', piece: placed.piece }]);
			if (!isOk) throw error;
			current = applied;
		}
		const [isExpanded, expandError, expanded] = expandCommands(current, simulator.simulate(current), [], [{ type: 'placePiece', pieceType: 'rail', hit: { marbleId: marble.id, hitId: from.id }, params: { entryDelay: 0.3 }, name: 'My Rail' }]);
		if (!isExpanded) throw expandError;
		const [isOk, error, chosen] = applyProjectCommands(current, expanded.commands);
		if (!isOk) throw error;
		expect(findLongGaps(chosen, marble.id).map((gap) => gap.bridgedBy)).not.toContain(null);
		const outcome = await buildTrack(chosen, localBuildDeps(simulator));
		expect(outcome.project.track.pieces.find((piece) => piece.name === 'My Rail')?.type).toBe('rail');
	}, MINUTES);
});

describe('stallWhy function', () => {
	function released(time: number): TProject {
		const project = createProject({ title: 'Stall' });
		const [marble] = project.marbles;
		if (marble == null) throw new Error('No marble');
		return { ...project, marbles: [{ ...marble, id: 'melody', name: 'Melody', start: { ...marble.start, time }, hits: [{ id: 'h1', time: 1.3 }, { id: 'h2', time: 1.8 }] }] };
	}

	// A stall once answered "why": "", with the release at 0 s and the first note at 1.3 s
	it('should name a cause even when the searches gave none', () => {
		const target = { marbleId: 'melody', hitId: 'h1' };

		expect(stallWhy(released(0), target, [])).toBe('Melody is released 1.3 s before its first note, a fall too long to aim at it. Release it about 0.5 s before the note.');
		expect(stallWhy(released(0.8), target, ['', ' '])).toBe('No piece tried here played this note of Melody on time.');
		expect(stallWhy(released(0), target, ['gapPiece: no rail holds the marble that long', ''])).toBe('No rail holds the marble that long');
	});
});
