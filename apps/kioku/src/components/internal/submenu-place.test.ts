import { describe, expect, it } from 'vitest';
import { placeSubmenu, SUBMENU_EDGE } from './submenu-place';

// A window 800 high, rows of 24 under a 5px inset, ending on whole rows as `wholeRowsHeight` does
const WINDOW = 800;
const ROW = 24;
const INSET = 5;
const wholeRows = (room: number): number => Math.floor((room - INSET * 2) / ROW) * ROW + INSET * 2;
const place = (levelTop: number, rows: number) =>
	placeSubmenu({
		levelTop,
		height: rows * ROW + INSET * 2,
		windowHeight: WINDOW,
		wholeRows
	});

describe('placeSubmenu function', () => {
	it('should open level with its row where it fits whole', () => {
		expect(place(300, 18)).toEqual({ top: 300, maxHeight: null });
	});

	it('should slide up to show whole, as AppKit and Notion do, where it does not fit below its row', () => {
		// Room for 11 rows below: Turn into's 18 all show, ending the edge's margin above the window's bottom
		for (const levelTop of [500, 680]) {
			const placed = place(levelTop, 18);
			expect(placed.maxHeight).toBeNull();
			expect(placed.top + 18 * ROW + INSET * 2).toBe(WINDOW - SUBMENU_EDGE);
		}
	});

	it('should scroll only what is taller than the window, ending on a whole row', () => {
		const placed = place(700, 40);
		expect(placed.maxHeight).toBe(wholeRows(WINDOW - SUBMENU_EDGE * 2));
		expect(placed.top).toBeGreaterThanOrEqual(SUBMENU_EDGE);
		expect(placed.top + (placed.maxHeight ?? 0)).toBe(WINDOW - SUBMENU_EDGE);
	});

	it('should keep inside the window when its row is above the window’s top edge', () => {
		expect(place(-40, 4).top).toBe(SUBMENU_EDGE);
	});
});
