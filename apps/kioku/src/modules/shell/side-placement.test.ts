import { describe, expect, it } from 'vitest';
import {
	CENTER_PEEK_MAX,
	centerPeekBox,
	PAGE_BESIDE_PEEK,
	PAGE_BESIDE_SIDEBAR,
	PAGE_BESIDE_SURFACE,
	ROOM_INSET,
	sidebarGivesWay,
	sidePeekWidth,
	sideWidth
} from './side-placement';

describe('sideWidth', () => {
	it.each<[string, number, number, number]>([
		['a wide window has room for the panel at its own width', 1544, 320, 320],
		['a narrow window still docks it at its own width', 744, 320, 320],
		[
			'a pane barely wider than the surface keeps the page’s strip',
			400,
			320,
			400 - PAGE_BESIDE_SURFACE
		],
		['a pane narrower than the page’s strip shows nothing of it', 100, 320, 0]
	])('should size it so where %s', (_, pane, surface, width) => {
		expect(sideWidth(pane, surface, PAGE_BESIDE_SURFACE)).toBe(width);
	});
});

describe('sidePeekWidth', () => {
	const BESIDE = PAGE_BESIDE_PEEK;
	it.each<[string, number, number, number, number]>([
		['a wide window has room for the peek and its panel at their own widths', 1552, 480, 320, 800],
		[
			'a narrow window keeps the peek at its width while the tab’s page narrows to its strip',
			824,
			560,
			0,
			560
		],
		['a card too short for the strip beside the peek narrows the peek', 700, 560, 0, 700 - BESIDE],
		[
			'a narrow window keeps the peek’s panel and narrows the tab’s page',
			852,
			360,
			320,
			852 - BESIDE
		],
		['a card narrower than the tab’s strip shows nothing of it', 100, 360, 320, 0]
	])('should size it so where %s', (_, card, page, panel, width) => {
		expect(sidePeekWidth(card, { page, panel })).toBe(width);
	});
});

describe('sidebarGivesWay', () => {
	// A normal page's width
	const page = 754;
	it.each<[string, number, number, number | null, boolean]>([
		['a wide window keeps the sidebar beside the peek', 1800, 240, 560, false],
		['a window with room for a normal page beside the peek keeps it', 1562, 240, 560, false],
		['a window with any less gives its room to the peek', 1561, 240, 560, true],
		['a wider peek takes it sooner', 1600, 240, 800, true],
		['a window without a peek keeps it beside a readable page', 1000, 240, null, false],
		['a window too narrow for it and a readable page gives way', 840, 240, null, true],
		['a wider sidebar gives way sooner', 900, 330, null, true]
	])('should answer whether %s', (_, window, sidebar, peek, gives) => {
		expect(sidebarGivesWay(window, { sidebar, peek, page })).toBe(gives);
	});

	it('should keep a readable page at the threshold without a peek', () => {
		const sidebar = 240;
		const least = sidebar + ROOM_INSET + PAGE_BESIDE_SIDEBAR;
		expect(sidebarGivesWay(least, { sidebar, peek: null, page })).toBe(false);
		expect(sidebarGivesWay(least - 1, { sidebar, peek: null, page })).toBe(true);
	});
});

describe('centerPeekBox', () => {
	it('should keep its edge clear of the sidebar’s, beside it or well over it, inside the window', () => {
		for (const sidebar of [0, 224, 240, 330]) {
			for (let windowWidth = 800; windowWidth <= 2400; windowWidth += 10) {
				const { left, width } = centerPeekBox(windowWidth, sidebar);
				const at = `${String(windowWidth)} wide beside ${String(sidebar)}`;
				expect(left, at).toBeGreaterThanOrEqual(48);
				expect(left + width, at).toBeLessThanOrEqual(windowWidth - 48);
				if (sidebar > 0) {
					expect(Math.abs(left - sidebar), at).toBeGreaterThanOrEqual(24);
				}
			}
		}
	});

	it('should center in the pane beside the sidebar where it fits there, dimming only the pane, else in the window, dimming it all', () => {
		expect(centerPeekBox(1440, 240)).toEqual({ left: 340, width: CENTER_PEEK_MAX, scrim: 240 });
		expect(centerPeekBox(1440, 0)).toEqual({ left: 220, width: CENTER_PEEK_MAX, scrim: 0 });
		const narrow = centerPeekBox(1100, 240);
		expect(narrow.left * 2 + narrow.width).toBe(1100);
		expect(narrow.scrim).toBe(0);
	});
});
