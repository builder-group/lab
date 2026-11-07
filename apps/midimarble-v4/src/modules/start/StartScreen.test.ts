import { describe, expect, it } from 'vitest';
import { galleryColumns } from './StartScreen';

describe('galleryColumns', () => {
	it('takes the fewest columns whose larger tiles still show every example, so the gallery fills a tall window', () => {
		// The start window at 1440 × 900 with no recent projects: 1120 px across, about 726 px below Recent
		expect(galleryColumns(8, 1120, 726)).toBe(6);
	});

	it('keeps every example in one row when the window is short', () => {
		expect(galleryColumns(8, 1120, 300)).toBe(8);
	});

	it('takes as many columns as fit across at the smallest tile when no layout fits the height', () => {
		expect(galleryColumns(8, 600, 200)).toBe(4);
	});
});
