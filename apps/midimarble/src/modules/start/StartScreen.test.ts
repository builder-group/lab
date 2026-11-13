import { describe, expect, it } from 'vitest';
import { galleryLayout } from './StartScreen';

describe('galleryLayout', () => {
	it('fills the start window with two full rows of four large tiles, as Logic\'s Project Chooser does', () => {
		// The start window at 1440 × 900 with no recent projects: 1120 px across, about 726 px below Recent
		const layout = galleryLayout(8, 1120, 726);
		expect(layout.columns).toBe(4);
		// Each still is as wide as a quarter of the window and as tall as half the room below Recent allows
		expect(layout.stillHeight).toBeGreaterThan(300);
		expect(2 * ((layout.stillHeight ?? 0) + 26) + 12).toBeLessThanOrEqual(726);
	});

	it('keeps a still between square and the film\'s 9:16, with no half-empty row', () => {
		for (const [width, height] of [
			[1120, 726],
			[2200, 1100],
			[760, 560],
			[1120, 1400]
		] as const) {
			const { columns, stillHeight } = galleryLayout(8, width, height);
			expect(8 % columns).toBe(0);
			const still = (width - 8 * (columns - 1)) / columns - 8;
			if (stillHeight == null) continue;
			expect(stillHeight).toBeGreaterThanOrEqual(Math.floor(still) - 1);
			expect(stillHeight).toBeLessThanOrEqual((still * 16) / 9 + 1);
		}
	});

	it('takes one row of all eight in a wide, short window', () => {
		expect(galleryLayout(8, 2200, 420).columns).toBe(8);
	});

	it('keeps six examples in two full rows of three at 1024 × 680, squares narrower than the width once Recent takes room', () => {
		// 704 px across; about 509 px below Recent with no recent projects, about 420 with two rows of them
		expect(galleryLayout(6, 704, 509)).toMatchObject({ columns: 3 });
		const tight = galleryLayout(6, 704, 420);
		expect(tight.columns).toBe(3);
		expect(tight.stillHeight).toBe(tight.tileWidth != null ? tight.tileWidth - 8 : null);
		expect(2 * ((tight.stillHeight ?? 0) + 26) + 12).toBeLessThanOrEqual(420);
	});

	it('takes as many columns as fit across at the smallest tile when no full rows fit', () => {
		expect(galleryLayout(8, 600, 200)).toEqual({ columns: 4, stillHeight: null });
	});
});
