import { describe, expect, it } from 'vitest';
import { landingIndex, showsGap } from './useRowReorder';

describe('reordering rows', () => {
	it('lands a row in the gap it was dropped in, as the rows close up', () => {
		expect(landingIndex({ from: 0, to: 3 })).toBe(2);
		expect(landingIndex({ from: 2, to: 0 })).toBe(0);
		expect(landingIndex({ from: 1, to: 1 })).toBe(1);
		expect(landingIndex({ from: 1, to: 2 })).toBe(1);
	});

	it('marks only a gap that would move the row', () => {
		expect(showsGap(null, 0)).toBe(false);
		expect(showsGap({ from: 1, to: 1 }, 1)).toBe(false);
		expect(showsGap({ from: 1, to: 2 }, 2)).toBe(false);
		expect(showsGap({ from: 1, to: 3 }, 3)).toBe(true);
		expect(showsGap({ from: 1, to: 0 }, 0)).toBe(true);
		expect(showsGap({ from: 1, to: 0 }, 3)).toBe(false);
	});
});
