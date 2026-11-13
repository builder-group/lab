import { describe, expect, it } from 'vitest';
import { CLIP_MAX_FRAMES, clipPlan, sheetLayout } from './clip-sheet';

const timeline = { fps: 30, startTime: 0, total: 901 };

describe('clipPlan function', () => {
	it('should show every frame of a short stretch, both ends included', () => {
		const plan = clipPlan({ from: 1, to: 1.5 }, timeline);
		expect(plan.indices).toEqual(Array.from({ length: 16 }, (_, index) => 30 + index));
		expect(plan.fps).toBe(30);
		expect(plan.times.at(-1)).toBeCloseTo(1.5);
		expect(plan.isLowered).toBe(false);
	});

	it('should thin a longer stretch to fit the sheet', () => {
		const plan = clipPlan({ from: 0, to: 6 }, timeline);
		expect(plan.indices.length).toBeLessThanOrEqual(CLIP_MAX_FRAMES);
		expect(plan.indices[0]).toBe(0);
		expect(plan.fps).toBeCloseTo(30 / 7);
		// Thinned without a rate asked is not lowered: the rate was the sheet's to choose
		expect(plan.isLowered).toBe(false);
	});

	it('should keep an asked rate that fits and lower one that does not', () => {
		expect(clipPlan({ from: 2, to: 4 }, timeline, 10)).toMatchObject({ fps: 10, isLowered: false });
		expect(clipPlan({ from: 2, to: 4 }, timeline, 10).indices).toHaveLength(21);
		const lowered = clipPlan({ from: 0, to: 4 }, timeline, 30);
		expect(lowered.isLowered).toBe(true);
		expect(lowered.indices.length).toBeLessThanOrEqual(CLIP_MAX_FRAMES);
	});

	it('should stay inside the frames there are', () => {
		const plan = clipPlan({ from: 29.9, to: 31 }, timeline);
		expect(Math.max(...plan.indices)).toBe(900);
	});
});

describe('sheetLayout function', () => {
	it('should lay portrait frames out near square, inside the long side', () => {
		const layout = sheetLayout(30, { width: 360, height: 640 });
		expect(layout.columns * layout.rows).toBeGreaterThanOrEqual(30);
		expect(Math.max(layout.width, layout.height)).toBeLessThanOrEqual(1600);
		expect(layout.width / layout.height).toBeGreaterThan(0.6);
		expect(layout.width / layout.height).toBeLessThan(1.6);
	});

	it('should keep a few frames at their own size', () => {
		expect(sheetLayout(2, { width: 360, height: 203 })).toMatchObject({ cellWidth: 360, cellHeight: 203 });
		expect(sheetLayout(4, { width: 360, height: 640 })).toMatchObject({ rows: 2, cellWidth: 360, cellHeight: 640 });
	});
});
