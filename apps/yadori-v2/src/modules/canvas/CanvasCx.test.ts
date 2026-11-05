import { describe, expect, it } from 'vitest';
import { fitted, niceStep, screenToWorld, worldToScreen, zoomedAt } from './camera';

describe('the camera', () => {
	it('should keep the point under the cursor where it is when zooming', () => {
		const camera = { x: 40, y: 40, zoom: 0.25 };
		const before = screenToWorld(camera, { x: 200, y: 120 });
		const after = zoomedAt(camera, { x: 200, y: 120 }, 2);
		expect(worldToScreen(after, before).x).toBeCloseTo(200);
		expect(worldToScreen(after, before).y).toBeCloseTo(120);
	});

	it('should frame a box in the middle of a viewport', () => {
		const camera = fitted({ x: 100, y: 100, width: 1000, height: 500 }, { x: 0, y: 0, width: 500, height: 500 });
		expect(camera.zoom).toBeCloseTo(0.5);
		expect(worldToScreen(camera, { x: 600, y: 350 })).toEqual({ x: 250, y: 250 });
	});

	it('should pick a round step of at least the wanted width', () => {
		expect(niceStep(0.5, 56)).toBe(200);
		expect(niceStep(1, 14)).toBe(20);
	});
});
