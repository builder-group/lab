import { describe, expect, it } from 'vitest';
import type { TPoint } from './camera';
import { workOutLanes } from './lanes';

const SHARED: TPoint[] = [
	{ x: 0, y: 0 },
	{ x: 100, y: 0 },
	{ x: 100, y: 500 },
	{ x: 400, y: 500 }
];

describe('workOutLanes', () => {
	it('should leave a route alone that shares its way with none', () => {
		const route = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 500 }];
		const [only] = workOutLanes([route], [null], 1);
		expect(only?.drawn).toBe(route);
		expect(only?.segmentOf).toEqual([0, 1]);
	});

	it('should spread routes along one line a set distance apart on screen, at any zoom', () => {
		for (const zoom of [0.3, 1]) {
			const other = [{ x: -50, y: 700 }, { x: 100, y: 700 }, { x: 100, y: 100 }, { x: 300, y: 100 }];
			const [one, two] = workOutLanes([SHARED, other], [null, null], zoom);
			const xOf = (points: TPoint[] | undefined): number => (points ?? []).find((point, index, all) => index > 0 && Math.abs((all[index - 1] as TPoint).x - point.x) < 0.01 && Math.abs((all[index - 1] as TPoint).y - point.y) > 200)?.x ?? NaN;
			expect(Math.abs(xOf(one?.drawn) - xOf(two?.drawn)) * zoom).toBeCloseTo(4.5, 1);
		}
	});

	it('should keep the ends on their ports, stepping into a lane just after', () => {
		const second = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 800 }];
		const [one, two] = workOutLanes([SHARED, second], [null, null], 1);
		expect(one?.drawn[0]).toEqual({ x: 0, y: 0 });
		expect(two?.drawn[0]).toEqual({ x: 0, y: 0 });
		expect(one?.drawn.at(-1)).toEqual({ x: 400, y: 500 });
		expect(two?.drawn.at(-1)).toEqual({ x: 100, y: 800 });
		// Each drawn segment still points back at the route's own
		expect(Math.max(...(one?.segmentOf ?? []))).toBe(SHARED.length - 2);
		// And the route's own points stay one for one, for taking hold of its bends
		expect(one?.bends).toHaveLength(SHARED.length);
	});

	it('should not spread routes that are on one line but apart along it', () => {
		const a = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
		const b = [{ x: 200, y: 0 }, { x: 300, y: 0 }];
		const [one, two] = workOutLanes([a, b], [null, null], 1);
		expect(one?.drawn).toBe(a);
		expect(two?.drawn).toBe(b);
	});

	it('should keep thick lines apart by their real width', () => {
		const a = [{ x: 0, y: 0 }, { x: 500, y: 0 }];
		const b = [{ x: 0, y: 2 }, { x: 500, y: 2 }];
		const lanes = workOutLanes([a, b], [20, 20], 1);
		const yOf = (index: number): number => (lanes[index]?.drawn[Math.floor((lanes[index]?.drawn.length ?? 0) / 2)] as TPoint).y;
		expect(Math.abs(yOf(0) - yOf(1))).toBeGreaterThanOrEqual(20);
	});
});
