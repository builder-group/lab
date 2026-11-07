import { describe, expect, it } from 'vitest';
import type { TBox, TPoint } from './camera';
import { routeAround, routeBetween, routeIsClear, type TRouteEnd } from './route-around';

const box = (x: number, y: number, width: number, height: number): TBox => ({ x, y, width, height });

function end(x: number, y: number, side: TRouteEnd['side'], own: TBox | null = null): TRouteEnd {
	return { x, y, side, own };
}

function isSquare(route: TPoint[]): boolean {
	return route.every((point, index) => {
		const next = route[index + 1];
		return next == null || point.x === next.x || point.y === next.y;
	});
}

describe('routeBetween', () => {
	it('should pass through a narrow gap in a row, close by the parts, rather than around the whole row', () => {
		const row = Array.from({ length: 12 }, (_, index) => box(index * 112 - 600, 0, 100, 100));
		const route = routeAround(end(6, -200, 'bottom'), end(6, 300, 'top'), row);
		const longest = Math.max(...(route ?? []).map((point) => Math.abs(point.x)));
		expect(longest).toBeLessThan(120);
		expect(routeIsClear(route ?? [], row, null, null, 2)).toBe(true);
	});

	it('should go around another part\'s name where that costs little, and pass over its own', () => {
		const name = box(-60, 100, 120, 30);
		const blocked = routeBetween(end(0, 0, 'bottom'), end(0, 300, 'top'), [], [name]);
		expect(routeIsClear(blocked, [name], null, null, 0)).toBe(true);
		const own = routeBetween({ ...end(0, 0, 'bottom'), name }, end(0, 300, 'top'), [], [name]);
		expect(own).toEqual([{ x: 0, y: 0 }, { x: 0, y: 300 }]);
	});

	it('should not loop around its own part\'s name to leave it', () => {
		const body = box(0, 100, 100, 40);
		const withName = box(0, 60, 100, 80);
		const to = box(0, -400, 100, 100);
		const wall = box(-60, -200, 240, 80);
		const start: TRouteEnd = { x: 50, y: 100, side: 'top', own: withName, body };
		const route = routeAround(start, end(50, -300, 'bottom', to), [withName, to, wall]);

		// It goes up from the port and turns only for the part in its way, not at the height of its own name
		expect(route?.[0]).toEqual({ x: 50, y: 100 });
		expect(route?.[1]?.y).toBeLessThan(withName.y - 100);
	});

	it('should spend as little as it can across a part covering its port', () => {
		const cover = box(100, 0, 300, 400);
		const from = box(-200, 50, 300, 300);
		const to = box(100, -300, 100, 100);
		const route = routeBetween(end(100, 300, 'right', from), end(150, -200, 'bottom', to), [from, cover, to]);
		const across = route.slice(1).reduce((total, point, index) => {
			const previous = route[index] as TPoint;
			const left = Math.max(Math.min(previous.x, point.x), cover.x);
			const right = Math.min(Math.max(previous.x, point.x), cover.x + cover.width);
			const top = Math.max(Math.min(previous.y, point.y), cover.y);
			const bottom = Math.min(Math.max(previous.y, point.y), cover.y + cover.height);
			return right >= left && bottom >= top ? total + (right - left) + (bottom - top) : total;
		}, 0);
		expect(across).toBeLessThan(200);
	});

	it('should leave a plain route alone when it touches nothing', () => {
		const from = box(0, 0, 100, 100);
		const to = box(400, 0, 100, 100);
		const route = routeBetween(end(100, 50, 'right', from), end(400, 50, 'left', to), [from, to]);

		expect(route).toEqual([{ x: 100, y: 50 }, { x: 400, y: 50 }]);
	});

	it('should go around a part in the way', () => {
		const from = box(0, 0, 100, 100);
		const to = box(800, 0, 100, 100);
		const wall = box(350, -100, 200, 300);
		const boxes = [from, to, wall];
		const route = routeBetween(end(100, 50, 'right', from), end(800, 50, 'left', to), boxes);

		expect(isSquare(route)).toBe(true);
		expect(route[0]).toEqual({ x: 100, y: 50 });
		expect(route.at(-1)).toEqual({ x: 800, y: 50 });
		expect(routeIsClear(route, boxes, from, to)).toBe(true);
		expect(route.length).toBeLessThanOrEqual(6);
	});

	it('should not go through the part it starts from when the way lies behind it', () => {
		const from = box(0, 0, 100, 100);
		const to = box(-400, 0, 100, 100);
		const boxes = [from, to];
		const route = routeBetween(end(100, 50, 'right', from), end(-300, 50, 'right', to), boxes);

		expect(routeIsClear(route, boxes, from, to)).toBe(true);
		expect(isSquare(route)).toBe(true);
	});

	it('should find a way through a gap between parts', () => {
		const from = box(0, 0, 50, 50);
		const to = box(600, 0, 50, 50);
		const left = box(300, -1000, 50, 980);
		const right = box(300, 70, 50, 980);
		const boxes = [from, to, left, right];
		const route = routeBetween(end(50, 25, 'right', from), end(600, 25, 'left', to), boxes);

		expect(routeIsClear(route, boxes, from, to, 0)).toBe(true);
	});

	it('should give the same route for the same input', () => {
		const from = box(0, 0, 100, 100);
		const to = box(800, 300, 100, 100);
		const boxes = [from, to, box(350, -100, 200, 500)];
		const a = end(100, 50, 'right', from);
		const b = end(800, 350, 'left', to);

		expect(routeBetween(a, b, boxes)).toEqual(routeBetween(a, b, boxes));
	});

	it('should stay fast with 500 parts on the canvas', () => {
		const boxes: TBox[] = [];
		for (let row = 0; row < 25; row++) {
			for (let column = 0; column < 20; column++) {
				boxes.push(box(column * 500, row * 500, 300, 300));
			}
		}
		const from = boxes[0] as TBox;
		const to = boxes[boxes.length - 1] as TBox;
		const startedAt = performance.now();
		const route = routeAround(end(300, 150, 'right', from), end(9500, 12150, 'left', to), boxes);
		const elapsed = performance.now() - startedAt;

		expect(route).not.toBeNull();
		expect(routeIsClear(route as TPoint[], boxes, from, to)).toBe(true);
		expect(elapsed).toBeLessThan(250);
	});
});
