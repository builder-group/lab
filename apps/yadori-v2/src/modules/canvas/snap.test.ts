import { describe, expect, it } from 'vitest';
import { snapBox, snapCoordinate } from './snap';

const box = (x: number, y: number, width = 100, height = 50) => ({ x, y, width, height });

describe('snapping a moved box', () => {
	it('should fall back to the grid', () => {
		const result = snapBox({ box: box(13, 27), others: [], threshold: 8, grid: 10 });
		expect(result.dx).toBe(-3);
		expect(result.dy).toBe(3);
		expect(result.guides).toEqual([]);
	});

	it('should prefer an alignment and show a guide spanning both things', () => {
		const result = snapBox({ box: box(304, 500), others: [box(300, 0)], threshold: 8, grid: 10 });
		expect(result.dx).toBe(-4);
		const guide = result.guides.find((one) => one.axis === 'x' && one.at === 300);
		expect(guide).toMatchObject({ from: 0, to: 550 });
	});

	it('should align centres and far edges too', () => {
		// The moved box's right edge meets the other's left edge
		expect(snapBox({ box: box(195, 0), others: [box(300, 300)], threshold: 8, grid: 10 }).dx).toBe(5);
		// Centres
		expect(snapBox({ box: box(304, 0, 100), others: [box(300, 300, 100)], threshold: 8, grid: 10 }).dx).toBe(-4);
	});

	it('should centre between two neighbours, with the gaps marked', () => {
		const result = snapBox({ box: box(246, 0), others: [box(0, 0, 200), box(400, 0, 200)], threshold: 8, grid: 10 });
		expect(result.dx).toBe(4);
		const marked = result.gaps.filter((gap) => gap.axis === 'x');
		expect(marked).toHaveLength(2);
		expect(marked[0]?.size).toBe(50);
	});

	it('should repeat the space of the pair beside it', () => {
		const result = snapBox({ box: box(404, 0), others: [box(0, 0, 100), box(200, 0, 100)], threshold: 8, grid: 10 });
		expect(result.dx).toBe(-4);
		expect(result.gaps.some((gap) => gap.size === 100)).toBe(true);
	});

	it('should line up ports with the far ends of their wires', () => {
		const result = snapBox({ box: box(0, 1003), others: [], movingLines: { x: [], y: [1020] }, targetLines: { x: [], y: [1015] }, threshold: 8, grid: 10 });
		expect(result.dy).toBe(-5);
	});

	it('should land on a whole millimetre when lining up with something at a fraction, and still show the guide', () => {
		const result = snapBox({ box: box(271, 500), others: [box(272.9, 0, 40, 40)], threshold: 8, grid: 10 });
		expect(271 + result.dx).toBe(273);
		expect(result.guides.length).toBeGreaterThan(0);
	});

	it('should keep a wire straight, lining up exactly with its far end', () => {
		const result = snapBox({ box: box(0, 1003), others: [], movingLines: { x: [], y: [1020] }, targetLines: { x: [], y: [1015.4] }, threshold: 8, grid: 10 });
		expect(result.dy).toBeCloseTo(-4.6);
	});

	it('should not catch beyond the threshold', () => {
		expect(snapBox({ box: box(320, 500), others: [box(300, 0, 40, 40)], threshold: 8, grid: 10 }).dx).toBe(0);
	});
});

describe('snapping one coordinate', () => {
	it('should prefer the nearest line and fall back to the grid', () => {
		expect(snapCoordinate(103, [100, 110], 8, 10)).toBe(100);
		expect(snapCoordinate(143, [100], 8, 10)).toBe(140);
	});
});
