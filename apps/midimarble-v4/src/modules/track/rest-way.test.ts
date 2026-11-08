import { describe, expect, it } from 'vitest';
import type { TSimulationResult } from '@/modules/simulation';
import { restWay } from './FloatingBar';

// A marble leaves Note 1's dot at (0, 0) and falls; a rail's hint lies level at y = -0.1 from x = -0.2 to 0
const samples = Array.from({ length: 40 }, (_, index) => ({ time: 1 + index * 0.01, position: { x: index * 0.001, y: -0.5 * 9.8 * (index * 0.01) ** 2 } }));
const result = {
	hits: [
		{ marbleId: 'm', hitId: 'a', targetTime: 1, dot: { x: 0, y: 0 } },
		{ marbleId: 'm', hitId: 'b', targetTime: 3, dot: { x: -0.25, y: -0.2 } }
	],
	marbles: [{ marbleId: 'm', samples }]
} as unknown as TSimulationResult;
const rail = { path: [{ x: 0.03, y: -0.1 }, { x: -0.2, y: -0.1 }] };

describe('restWay', () => {
	it('draws one way over a rest: from the note before it into the rail, and from the rail down to the next dot', () => {
		const way = restWay(result, 'm', { fromHitId: 'a', toHitId: 'b' }, [rail], null);
		expect(way).not.toBeNull();
		const { lead, fall } = way ?? {};
		expect(lead?.[0]).toEqual({ x: 0, y: 0 });
		// The lead ends where the run meets the rail
		expect(Math.abs((lead?.at(-1)?.y ?? 0) + 0.1)).toBeLessThan(0.015);
		// The fall starts at the rail's end nearest the next dot, level, and ends on the dot
		expect(fall?.[0]).toEqual({ x: -0.2, y: -0.1 });
		expect(Math.abs((fall?.[1]?.y ?? 0) - -0.1)).toBeLessThan(0.002);
		expect(fall?.at(-1)).toEqual({ x: -0.25, y: -0.2 });
	});

	it('draws nothing of its own when the run never meets the hint', () => {
		expect(restWay(result, 'm', { fromHitId: 'a', toHitId: 'b' }, [{ path: [{ x: 1, y: 1 }, { x: 2, y: 1 }] }], null)).toBeNull();
	});
});
