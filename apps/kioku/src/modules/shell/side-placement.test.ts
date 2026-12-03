import { describe, expect, it } from 'vitest';
import { sidePlacement, type TSidePlacement } from './side-placement';

// A page's normal column, `--w-page-column`
const COLUMN = 804;

describe('sidePlacement', () => {
	it.each<[string, number, number, TSidePlacement]>([
		['the page keeps exactly its column beside the panel', COLUMN + 320, 320, 'docked'],
		['the page would lose a pixel of its column', COLUMN + 319, 320, 'floating'],
		['a wide window has room for the panel', 1544, 320, 'docked'],
		['a wider panel floats sooner, the page keeping the same column', 1200, 440, 'floating'],
		['a narrower panel docks in the same pane', 1200, 280, 'docked'],
		['a side peek with its gap leaves a wide window the column', 1544, 568, 'docked'],
		['a side peek would squash the page in a laptop window', 1184, 568, 'floating'],
		['a pane already narrower than the column', 744, 280, 'floating'],
		['the panel in a narrow peek, whose own page would squash', 560, 320, 'floating'],
		['the panel in a peek widened past the column and the panel', 1180, 320, 'docked']
	])('should place it so where %s', (_, pane, surface, placement) => {
		expect(sidePlacement(pane, COLUMN, surface)).toBe(placement);
	});
});
