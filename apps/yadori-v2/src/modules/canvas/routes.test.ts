import { describe, expect, it } from 'vitest';
import { autoRoute, fitRoute, moveSegment, routeLength, routePath, simplifyRoute, splitRoute, stretchEnd, stretchStart, withMovableSegment, type TAnchor } from './routes';

function isSquare(route: { x: number; y: number }[]): boolean {
	return route.every((point, index) => {
		const previous = route[index - 1];
		return previous == null || previous.x === point.x || previous.y === point.y;
	});
}

describe('square routes', () => {
	const right = (x: number, y: number): TAnchor => ({ x, y, side: 'right' });
	const left = (x: number, y: number): TAnchor => ({ x, y, side: 'left' });
	const top = (x: number, y: number): TAnchor => ({ x, y, side: 'top' });

	it('should run straight between ports that face each other on one line', () => {
		expect(autoRoute(right(0, 0), left(500, 0))).toEqual([
			{ x: 0, y: 0 },
			{ x: 500, y: 0 }
		]);
	});

	it('should make a Z between facing ports on different lines, and stay square', () => {
		const route = autoRoute(right(0, 0), left(500, 200));
		expect(route).toEqual([
			{ x: 0, y: 0 },
			{ x: 250, y: 0 },
			{ x: 250, y: 200 },
			{ x: 500, y: 200 }
		]);
	});

	it('should leave each port straight when the ports face other ways', () => {
		for (const route of [autoRoute(top(0, 0), left(500, -300)), autoRoute(left(0, 0), right(500, 300)), autoRoute(top(0, 0), top(400, 100)), autoRoute(right(0, 0), right(300, 200))]) {
			expect(isSquare(route)).toBe(true);
			expect(route.length).toBeGreaterThanOrEqual(3);
		}
	});

	it('should reach a free end at the cursor', () => {
		const route = autoRoute(right(0, 0), { x: 200, y: 90, side: null });
		expect(route[0]).toEqual({ x: 0, y: 0 });
		expect(route.at(-1)).toEqual({ x: 200, y: 90 });
		expect(isSquare(route)).toBe(true);
	});
});

describe('keeping shape when a port moves', () => {
	const route = [
		{ x: 0, y: 0 },
		{ x: 100, y: 0 },
		{ x: 100, y: 200 },
		{ x: 300, y: 200 }
	];

	it('should stretch only the segment touching the moved port', () => {
		expect(stretchStart(route, { x: 20, y: 50 })).toEqual([
			{ x: 20, y: 50 },
			{ x: 100, y: 50 },
			{ x: 100, y: 200 },
			{ x: 300, y: 200 }
		]);
		expect(stretchEnd(route, { x: 300, y: 260 })).toEqual([
			{ x: 0, y: 0 },
			{ x: 100, y: 0 },
			{ x: 100, y: 260 },
			{ x: 300, y: 260 }
		]);
	});

	it('should give a straight route two bends when it can no longer be straight', () => {
		const stretched = stretchStart(
			[
				{ x: 0, y: 0 },
				{ x: 400, y: 0 }
			],
			{ x: 0, y: 100 }
		);
		expect(stretched).toEqual([
			{ x: 0, y: 100 },
			{ x: 200, y: 100 },
			{ x: 200, y: 0 },
			{ x: 400, y: 0 }
		]);
	});

	it('should follow its ports, and make a fresh route when it has none', () => {
		expect(fitRoute(route, { x: 0, y: 0, side: 'right' }, { x: 300, y: 200, side: 'left' })).toEqual(route);
		expect(fitRoute([], { x: 0, y: 0, side: 'right' }, { x: 300, y: 0, side: 'left' })).toEqual([
			{ x: 0, y: 0 },
			{ x: 300, y: 0 }
		]);
	});
});

describe('draggable segments', () => {
	it('should keep the port in place when dragging a segment that touches it', () => {
		const straight = [
			{ x: 0, y: 0 },
			{ x: 300, y: 0 }
		];
		const prepared = withMovableSegment(straight, 0);
		const moved = moveSegment(prepared.route, prepared.segment, 80);
		expect(moved[0]).toEqual({ x: 0, y: 0 });
		expect(moved.at(-1)).toEqual({ x: 300, y: 0 });
		expect(isSquare(moved)).toBe(true);
		expect(moved.some((point) => point.y === 80)).toBe(true);
	});

	it('should remove bends left in a straight line', () => {
		expect(
			simplifyRoute([
				{ x: 0, y: 0 },
				{ x: 100, y: 0 },
				{ x: 100, y: 0 },
				{ x: 200, y: 0 },
				{ x: 200, y: 50 }
			])
		).toEqual([
			{ x: 0, y: 0 },
			{ x: 200, y: 0 },
			{ x: 200, y: 50 }
		]);
	});
});

describe('measuring and drawing', () => {
	it('should measure along the route', () => {
		expect(
			routeLength([
				{ x: 0, y: 0 },
				{ x: 300, y: 0 },
				{ x: 300, y: 400 }
			])
		).toBe(700);
	});

	it('should split a route at a cut point', () => {
		const [before, after] = splitRoute(
			[
				{ x: 0, y: 0 },
				{ x: 300, y: 0 },
				{ x: 300, y: 400 }
			],
			0,
			{ x: 100, y: 0 }
		);
		expect(before).toEqual([
			{ x: 0, y: 0 },
			{ x: 100, y: 0 }
		]);
		expect(after).toEqual([
			{ x: 100, y: 0 },
			{ x: 300, y: 0 },
			{ x: 300, y: 400 }
		]);
	});

	it('should round corners in the path', () => {
		expect(
			routePath([
				{ x: 0, y: 0 },
				{ x: 100, y: 0 },
				{ x: 100, y: 100 }
			])
		).toContain('Q100 0');
	});
});
