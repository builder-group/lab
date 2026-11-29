import { describe, expect, it } from 'vitest';
import { changesHeight, SECTION_MIN } from './use-changes-layout';

describe('changesHeight function', () => {
	it('should fit a few files and leave the rest to Versions', () => {
		expect(changesHeight({ available: 800, changes: 100, versions: 2000 }, null)).toBe(100);
	});

	it('should give many files their share, and more while Versions needs less', () => {
		expect(changesHeight({ available: 800, changes: 1000, versions: 2000 }, null)).toBe(480);
		expect(changesHeight({ available: 800, changes: 1000, versions: 200 }, null)).toBe(600);
	});

	it('should take at most what the rail set, never more than the files need', () => {
		expect(changesHeight({ available: 800, changes: 1000, versions: 2000 }, 300)).toBe(300);
		expect(changesHeight({ available: 800, changes: 100, versions: 2000 }, 300)).toBe(100);
	});

	it('should keep both sections at their smallest in a short sidebar', () => {
		expect(changesHeight({ available: 800, changes: 1000, versions: 2000 }, 10)).toBe(SECTION_MIN);
		expect(changesHeight({ available: 800, changes: 1000, versions: 2000 }, 790)).toBe(
			800 - SECTION_MIN
		);
		expect(changesHeight({ available: 100, changes: 1000, versions: 2000 }, null)).toBe(
			SECTION_MIN
		);
	});
});
