import { describe, expect, it } from 'vitest';
import { wholeRowsEnd } from './popup-scroll';

// Rows of 24 under a 5px top inset, a group label of 24 after the third, as a menu lays them out
const BOTTOMS = [29, 53, 77, 125, 149, 173];

describe('wholeRowsEnd function', () => {
	it('should end on the last row that fits whole with the bottom inset under it', () => {
		expect(wholeRowsEnd(BOTTOMS, 5, 100)).toBe(82);
		expect(wholeRowsEnd(BOTTOMS, 5, 154)).toBe(154);
	});

	it('should never end on a group label, skipping back to the row above it', () => {
		// Room for the label under the third row, not for the row under the label
		expect(wholeRowsEnd(BOTTOMS, 5, 120)).toBe(82);
	});

	it('should give nothing when not even the first row fits', () => {
		expect(wholeRowsEnd(BOTTOMS, 5, 20)).toBeNull();
	});
});
