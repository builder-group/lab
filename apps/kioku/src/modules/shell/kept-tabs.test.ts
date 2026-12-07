import { describe, expect, it } from 'vitest';
import { HIDDEN_ELEMENTS, KEPT_HIDDEN, withinBound, withShown } from './kept-tabs';

describe('withShown', () => {
	it('should put the tab shown first and drop tabs that are gone', () => {
		const tabs = new Set(['a', 'b', 'c']);

		expect(withShown(['a', 'b', 'gone'], 'c', tabs)).toEqual(['c', 'a', 'b']);
		expect(withShown(['c', 'a', 'b'], 'b', tabs)).toEqual(['b', 'c', 'a']);
		// Versions or Settings shows: every Pages tab is hidden
		expect(withShown(['b', 'c'], null, tabs)).toEqual(['b', 'c']);
	});
});

describe('withinBound', () => {
	it('should keep the tab shown and the latest hidden ones up to the count', () => {
		const kept = ['shown', ...Array.from({ length: KEPT_HIDDEN + 2 }, (_, i) => `hidden ${i}`)];

		const bounded = withinBound(kept, true, () => 10);

		expect(bounded).toEqual(kept.slice(0, KEPT_HIDDEN + 1));
	});

	it('should drop the oldest hidden tabs once they hold too many elements together', () => {
		const sizes: Record<string, number> = {
			shown: HIDDEN_ELEMENTS * 2,
			latest: HIDDEN_ELEMENTS / 2,
			older: HIDDEN_ELEMENTS / 2,
			oldest: 10
		};

		const bounded = withinBound(
			['shown', 'latest', 'older', 'oldest'],
			true,
			(id) => sizes[id] ?? 0
		);

		// The tab shown stays whatever it holds
		expect(bounded).toEqual(['shown', 'latest', 'older']);
	});
});
