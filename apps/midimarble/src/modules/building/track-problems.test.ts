import { describe, expect, it } from 'vitest';
import type { TProject } from '@/modules/project';
import { pathDepth, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import { extraStrikes, MIN_PIECE_GAP, railReturns, rollingHits, touchingPairs, visualShapes } from './track-problems';

function platform(pieceId: string, x: number, y: number, hitTime = 1, angle = 0, depth = 0.03): TResolvedPiece {
	return { pieceId: pieceId, type: 'platform', position: { x, y }, angle, params: { length: 0.09, thickness: 0.012, depth }, status: 'placed', hitTime } as unknown as TResolvedPiece;
}

function project(hitIds: string[]): TProject {
	return {
		film: { camera: { tilt: 1.15 } },
		marbles: [{ id: 'marble', name: 'Melody', radius: 0.012, hits: hitIds.map((id, index) => ({ id, time: index + 1 })) }],
		track: { pieces: hitIds.map((id) => ({ id: `piece-${id}`, type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId: 'marble', hitId: id, contactAt: 0.5 } })) }
	} as unknown as TProject;
}

function run(pieces: TResolvedPiece[], contacts: { time: number; other: string; speed?: number }[] = [], times: Record<string, number> = {}): TSimulationResult {
	return {
		duration: 10,
		pieces,
		marbles: [{ marbleId: 'marble', radius: 0.012, samples: [] }],
		contacts: contacts.map((contact) => ({ time: contact.time, marbleId: 'marble', otherId: contact.other, kind: 'piece', position: { x: 0, y: 0 }, speed: contact.speed ?? 1 })),
		hits: Object.entries(times).map(([hitId, time]) => ({ marbleId: 'marble', hitId, targetTime: time, pieceId: `piece-${hitId}`, dot: { x: 0, y: 0 }, velocity: null, actualTime: time, error: 0, status: 'onTime' }))
	} as unknown as TSimulationResult;
}

describe('visualShapes function', () => {
	it('should grow a platform below its top face to the deepest skin', () => {
		const [shape] = visualShapes(platform('a', 0, 0), 0.012);
		if (shape?.kind !== 'box') throw new Error('Not a box');
		// A Gift is 2.125 marble radii deep and the top face stays at the hitbox's
		expect(shape.box.halfThickness * 2).toBeGreaterThan(0.025);
		expect(shape.box.cy + shape.box.halfThickness).toBeCloseTo(0.006, 6);
		expect(shape.box.halfLength).toBeGreaterThan(0.045);
	});
});

describe('touchingPairs function', () => {
	it('should name two platforms whose skins touch though their hitboxes stand clear', () => {
		// The hitboxes are 1.8 cm apart, but the upper one's skin hangs about 1.4 cm below its hitbox
		const pieces = [platform('piece-a', 0, 0.03, 1), platform('piece-b', 0, 0, 2)];
		const pairs = touchingPairs(project(['a', 'b']), run(pieces));
		expect(pairs.map((pair) => [pair.a, pair.b])).toEqual([['piece-a', 'piece-b']]);
		expect(pairs[0]?.gap).toBeLessThan(MIN_PIECE_GAP);
	});

	it('should leave bars alone that only lie over each other in the film, however deep', () => {
		const pieces = [platform('piece-a', 0, 0.08, 1, 0, 0.12), platform('piece-b', 0, 0, 2, 0, 0.12)];
		expect(touchingPairs(project(['a', 'b']), run(pieces))).toEqual([]);
	});

	it('should leave pieces apart by the least gap alone', () => {
		expect(touchingPairs(project(['a', 'b']), run([platform('piece-a', -0.1, 0), platform('piece-b', 0.1, 0)]))).toEqual([]);
	});
});

describe('extraStrikes function', () => {
	it('should count a second strike of a platform between notes', () => {
		const strikes = extraStrikes(project(['a', 'b']), run([platform('piece-a', 0, 0)], [{ time: 1, other: 'piece-a' }, { time: 1.2, other: 'piece-a' }], { a: 1, b: 2 }));
		expect(strikes).toMatchObject([{ pieceId: 'piece-a', times: 2, time: 1.2 }]);
	});

	it('should read one bounce reported over a few steps as one strike', () => {
		expect(extraStrikes(project(['a', 'b']), run([platform('piece-a', 0, 0)], [{ time: 1, other: 'piece-a' }, { time: 1.01, other: 'piece-a' }], { a: 1, b: 2 }))).toEqual([]);
	});

	it('should let the marble roll to rest after its last note', () => {
		const contacts = [{ time: 2, other: 'piece-b' }, { time: 2.3, other: 'piece-b', speed: 0.05 }];
		expect(extraStrikes(project(['a', 'b']), run([platform('piece-b', 0, 0)], contacts, { a: 1, b: 2 }))).toEqual([]);
	});
});

describe('rollingHits function', () => {
	/** A marble at height `heightOf(seconds after the note)` above a platform's top face, whose note is at 1 s and next at 1.5 s */
	function flight(heightOf: (after: number) => number, type = 'platform'): { project: TProject; result: TSimulationResult } {
		const base = project(['a', 'b']);
		const samples = Array.from({ length: 200 }, (_, index) => ({ time: index / 120, position: { x: 0, y: 0.006 + 0.012 + heightOf(Math.max(0, index / 120 - 1)) } }));
		const piece = platform('piece-a', 0, 0);
		base.track.pieces.forEach((piece) => {
			if (piece.id === 'piece-a') piece.type = type;
		});
		const result = run([piece], [{ time: 1, other: 'piece-a' }], { a: 1, b: 1.5 });
		return { project: base, result: { ...result, marbles: [{ marbleId: 'marble', radius: 0.012, samples }] } as unknown as TSimulationResult };
	}

	it('should name a marble that stays on its platform after the note', () => {
		const { project: rolled, result } = flight((after) => after * 0.01);
		expect(rollingHits(rolled, result)).toMatchObject([{ pieceId: 'piece-a', hitId: 'a', time: 1 }]);
	});

	it('should name a marble that bounces off its platform, lands on it again and stays', () => {
		// Up 2 cm and down again by 0.2 s after the note, then on the platform until the next note
		const { project: landed, result } = flight((after) => (after < 0.2 ? 0.4 * after * (0.2 - after) * 5 : 0));
		const again = { ...result, contacts: [...result.contacts, { time: 1.2, marbleId: 'marble', otherId: 'piece-a', kind: 'piece' as const, position: { x: 0.01, y: 0 }, speed: 0.2 }] };
		expect(rollingHits(landed, again)).toMatchObject([{ pieceId: 'piece-a', hitId: 'a', time: 1.2 }]);
		expect(extraStrikes(landed, again)).toMatchObject([{ pieceId: 'piece-a', times: 2, time: 1.2 }]);
	});

	it('should leave a bounce alone, even a low one', () => {
		const { project: bounced, result } = flight((after) => after * 0.5);
		expect(rollingHits(bounced, result)).toEqual([]);
	});

	it('should leave rails and a marble after its last note alone', () => {
		const { project: railed, result } = flight((after) => after * 0.01, 'rail');
		expect(rollingHits(railed, result)).toEqual([]);
		const last = flight((after) => after * 0.01);
		expect(rollingHits(last.project, { ...last.result, hits: last.result.hits.filter((hit) => hit.hitId === 'b') })).toEqual([]);
		const lastNote = project(['a']);
		expect(rollingHits(lastNote, last.result)).toEqual([]);
	});

	it('should not judge a run that ends before the time a bounce has', () => {
		const { project: cut, result } = flight((after) => after * 0.01);
		const marble = result.marbles[0];
		if (marble == null) throw new Error('No marble');
		expect(rollingHits(cut, { ...result, marbles: [{ ...marble, samples: marble.samples.filter((sample) => sample.time < 1.05) }] })).toEqual([]);
	});
});

describe('railReturns function', () => {
	/** A rail 20 cm long at 10 cm, and where a marble's center rolls along it */
	const RAIL = { kind: 'capsule', a: { x: -0.2, y: 0.1 }, b: { x: 0, y: 0.1 }, radius: 0.00375 } as const;
	const ON_TOP = 0.1 + 0.00375 + 0.012;

	/**
	 * Notes a and b on platforms, and a rail across the rest after a, ridden from 1.1 s to 1.6 s; b plays at 2 s. The marble
	 * is on the rail in those times and the ones given, `above` it by that much when it's near, and far off otherwise
	 */
	function railed(contacts: { time: number; other: string; speed?: number }[], onRail: [number, number][] = [], above = 0): { project: TProject; result: TSimulationResult } {
		const base = project(['a', 'b']);
		base.track.pieces.push({ id: 'rail', type: 'rail', params: {}, angle: 0, place: { kind: 'follows', marbleId: 'marble', hitId: 'a' } } as unknown as TProject['track']['pieces'][number]);
		const ride = [{ time: 1, other: 'piece-a' }, { time: 1.1, other: 'rail' }, { time: 1.6, other: 'rail', speed: 0.1 }, { time: 2, other: 'piece-b' }];
		const rail = { pieceId: 'rail', type: 'rail', position: { x: -0.1, y: 0.1 }, angle: 0, params: {}, status: 'free', shapes: [RAIL] } as unknown as TResolvedPiece;
		const result = run([platform('piece-a', 0, 0), platform('piece-b', 0, -0.2, 2), rail], [...ride, ...contacts], { a: 1, b: 2 });
		const near = [...onRail];
		const samples = Array.from({ length: 3 * 240 }, (_, step) => {
			const time = step / 240;
			const isRiding = time >= 1.1 && time <= 1.6;
			const isNear = near.some(([from, to]) => time >= from && time <= to);
			const position = isRiding ? { x: -0.19 + (time - 1.1) * 0.3, y: ON_TOP } : isNear ? { x: -0.1, y: ON_TOP + above } : { x: 0.5, y: -0.5 };
			return { time, position, angle: 0, velocity: { x: 0, y: 0 } };
		});
		return { project: base, result: { ...result, marbles: [{ marbleId: 'marble', radius: 0.012, samples }] } as unknown as TSimulationResult };
	}

	it('should name a marble that bounces off the next note back onto the rail it left and rolls on it', () => {
		const { project: back, result } = railed([{ time: 2.15, other: 'rail' }], [[2.15, 2.5]]);
		expect(railReturns(back, result)).toMatchObject([{ pieceId: 'rail', hitId: 'b', notePieceId: 'piece-b' }]);
		expect(railReturns(back, result)[0]?.time).toBeCloseTo(2.15, 2);
		expect(railReturns(back, result)[0]?.position.y).toBeCloseTo(0.1 + RAIL.radius, 6);
	});

	it('should leave the ride along the rail before the next note alone', () => {
		const { project: ridden, result } = railed([]);
		expect(railReturns(ridden, result)).toEqual([]);
	});

	it('should leave a contact that never comes alone, as Rapier reports one 2 cm early', () => {
		// The marble comes 1.8 cm over the rail and goes on, and Rapier reports a contact with an approach speed
		const { project: passed, result } = railed([{ time: 2.3, other: 'rail', speed: 0.23 }], [[2.3, 2.6]], 0.018);
		expect(railReturns(passed, result)).toEqual([]);
	});

	it('should leave a graze of the rail alone', () => {
		// A bounce that clips the rail's end at the top of its arc is on it for 0.04 s
		const { project: grazed, result } = railed([{ time: 2.3, other: 'rail', speed: 0.3 }], [[2.3, 2.34]]);
		expect(railReturns(grazed, result)).toEqual([]);
	});
});

describe('pathDepth function', () => {
	const bar = (depth: number) => ({ type: 'platform', params: { depth } });

	it('should run the marble through the middle of a typical bar', () => {
		expect(pathDepth([bar(0.09), bar(0.09), bar(0.12)], 0.012)).toBeCloseTo(0.045);
	});

	it('should use the default Depth without bars, and stay clear of the wall', () => {
		expect(pathDepth([{ type: 'rail', params: {} }], 0.012)).toBeCloseTo(0.065);
		expect(pathDepth([bar(0.02)], 0.012)).toBeCloseTo(0.0125);
	});
});
