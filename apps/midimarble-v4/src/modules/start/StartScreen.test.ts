import { describe, expect, it } from 'vitest';
import { galleryColumns } from './StartScreen';

describe('galleryColumns', () => {
	it('fills the width with no half-empty last row, as Logic\'s Project Chooser does', () => {
		// The start window at 1440 × 900 with no recent projects: 1120 px across, about 726 px below Recent. Six columns
		// left two examples alone on a second row
		expect(galleryColumns(8, 1120, 726)).toBe(8);
	});

	it('takes the fewest columns whose larger tiles still show every example in full rows, so the gallery fills a tall window', () => {
		expect(galleryColumns(8, 1120, 900)).toBe(4);
	});

	it('takes the fewest columns that show every example when no full rows fit', () => {
		expect(galleryColumns(7, 900, 726)).toBe(5);
	});

	it('keeps every example in one row when the window is short', () => {
		expect(galleryColumns(8, 1120, 300)).toBe(8);
	});

	it('takes as many columns as fit across at the smallest tile when no layout fits the height', () => {
		expect(galleryColumns(8, 600, 200)).toBe(4);
	});
});
