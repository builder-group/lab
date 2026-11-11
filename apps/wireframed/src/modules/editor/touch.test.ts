import { describe, expect, it } from 'vitest';
import { pinchViewport } from './touch';

const start = { viewport: { x: 100, y: 50, scale: 1 }, distance: 100, center: { x: 200, y: 200 } };
const worldAt = (view: { x: number; y: number; scale: number }, point: { x: number; y: number }) => ({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale });

describe('pinch', () => {
	it('stays put until the fingers move', () => {
		expect(pinchViewport(start, { x: 150, y: 200 }, { x: 250, y: 200 })).toEqual(start.viewport);
	});

	it('zooms by the change in distance, about the point between the fingers', () => {
		const next = pinchViewport(start, { x: 100, y: 200 }, { x: 300, y: 200 });
		expect(next.scale).toBe(2);
		const before = worldAt(start.viewport, start.center);
		const after = worldAt(next, start.center);
		expect(after.x).toBeCloseTo(before.x);
		expect(after.y).toBeCloseTo(before.y);
	});

	it('pans when both fingers travel together', () => {
		const next = pinchViewport(start, { x: 170, y: 230 }, { x: 270, y: 230 });
		expect(next).toEqual({ scale: 1, x: 120, y: 80 });
	});

	it('keeps to the canvas limits', () => {
		const next = pinchViewport(start, { x: 0, y: 200 }, { x: 1000, y: 200 }, (scale) => Math.min(scale, 3));
		expect(next.scale).toBe(3);
	});
});
