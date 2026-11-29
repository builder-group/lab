import { describe, expect, it } from 'vitest';
import { BLOCK_MENU, fitsLeftOf, menuShortfall, placeAtLine } from './placement';

describe('placeAtLine function', () => {
	// The content area of a 720px window below an 85px top bar
	const bounds = { top: 93, bottom: 712, left: 248, right: 1272 };
	const size = { width: 320, maxHeight: 320, minBelow: 200, gap: 6 };

	it('should open below the line when 200px are free there, shortened to fit', () => {
		const place = placeAtLine({ top: 400, bottom: 424, left: 400 }, bounds, size);

		expect(place).toEqual({ isAbove: false, edge: 430, left: 400, maxHeight: 282 });
	});

	it('should open above the line with less than 200px below, never above the content area', () => {
		const place = placeAtLine({ top: 560, bottom: 584, left: 400 }, bounds, size);

		expect(place.isAbove).toBe(true);
		expect(place.edge).toBe(554);
		// Its top, edge minus height, stays at or below the content area's top
		expect(place.edge - place.maxHeight).toBeGreaterThanOrEqual(bounds.top);
	});

	it('should stay below a line near the top even with little room', () => {
		const place = placeAtLine({ top: 120, bottom: 144, left: 400 }, bounds, size);

		expect(place.isAbove).toBe(false);
		expect(place.maxHeight).toBe(320);
	});

	it('should keep the popover inside the content area sideways', () => {
		const place = placeAtLine({ top: 400, bottom: 424, left: 1200 }, bounds, size);

		expect(place.left).toBe(bounds.right - size.width);
	});
});

describe('menuShortfall function', () => {
	const bounds = { top: 300, bottom: 712, left: 248, right: 1272 };
	const handle = { top: 520, bottom: 544, left: 387, right: 405 };

	it('should scroll a block in the middle up until the menu fits below it', () => {
		const blocks = { top: 520, bottom: 544, left: 405, right: 1110 };

		expect(menuShortfall(handle, blocks, bounds)).toBe(BLOCK_MENU.height - (712 - 544 - 6));
	});

	it('should not scroll when the menu fits below or above the block', () => {
		const high = { top: 308, bottom: 332, left: 405, right: 1110 };
		const low = { top: 680, bottom: 704, left: 405, right: 1110 };

		expect(menuShortfall({ ...handle, top: 320, bottom: 344 }, high, bounds)).toBe(0);
		expect(menuShortfall({ ...handle, top: 680, bottom: 704 }, low, bounds)).toBe(0);
	});
});

describe('fitsLeftOf function', () => {
	const bounds = { top: 93, bottom: 712, left: 248, right: 1272 };

	it('should fit left of a handle with room for the menu', () => {
		expect(fitsLeftOf({ top: 300, bottom: 324, left: 560, right: 578 }, bounds, 260, 6)).toBe(true);
	});

	it('should not fit left of a handle near the sidebar', () => {
		expect(fitsLeftOf({ top: 300, bottom: 324, left: 387, right: 405 }, bounds, 260, 6)).toBe(
			false
		);
	});
});
