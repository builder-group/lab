import { describe, expect, it } from 'vitest';
import {
	PAGE_BESIDE_PEEK,
	PAGE_BESIDE_SIDEBAR,
	PAGE_BESIDE_SURFACE,
	PEEK_BESIDE_PANEL,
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
	const GAP = 8;
	const BESIDE = GAP + PAGE_BESIDE_PEEK;
	it.each<[string, number, number, number, number, number]>([
		[
			'a wide window has room for the peek and both panels at their own widths',
			1552,
			480,
			320,
			320,
			800
		],
		[
			'a narrow window keeps the peek at its width while the tab’s page narrows to its strip',
			824,
			560,
			0,
			0,
			560
		],
		[
			'a room too short for the strip beside the peek narrows the peek',
			700,
			560,
			0,
			0,
			700 - BESIDE
		],
		[
			'a narrow window keeps the tab’s panel and narrows the peek’s page',
			852,
			360,
			0,
			320,
			852 - BESIDE - 320
		],
		[
			'a narrow window keeps the peek’s panel and narrows the tab’s page',
			852,
			360,
			320,
			0,
			852 - BESIDE
		],
		[
			'a narrow window narrows both pages to their least, then the panels share what is left',
			852,
			360,
			320,
			320,
			PEEK_BESIDE_PANEL + (852 - BESIDE - PEEK_BESIDE_PANEL) / 2
		],
		['a room narrower than the tab’s strip shows nothing of it', 100, 360, 320, 320, 0]
	])('should size it so where %s', (_, room, page, panel, tabPanel, width) => {
		expect(sidePeekWidth(room, { page, panel, tabPanel, gap: GAP })).toBe(width);
	});
});

describe('sidebarGivesWay', () => {
	const PEEK = { width: 560, tabPanel: 0, gap: 8 };
	it.each<[string, number, number, Partial<typeof PEEK> | null, boolean]>([
		['a wide window keeps the sidebar beside the peek', 1800, 240, {}, false],
		['a laptop window keeps it while the page keeps its room', 1280, 240, {}, false],
		['a narrow window gives its room to the peek', 1000, 240, {}, true],
		['a wider peek takes it sooner', 1280, 240, { width: 800 }, true],
		['the tab’s panel takes room too', 1280, 240, { tabPanel: 320 }, true],
		['a window without a peek keeps it beside a readable page', 1000, 240, null, false],
		['a window too narrow for it and a readable page gives way', 840, 240, null, true],
		['a wider sidebar gives way sooner', 900, 330, null, true]
	])('should answer whether %s', (_, window, sidebar, peek, gives) => {
		expect(sidebarGivesWay(window, { sidebar, peek: peek && { ...PEEK, ...peek } })).toBe(gives);
	});

	it('should keep a readable page at the threshold without a peek', () => {
		const sidebar = 240;
		const least = sidebar + ROOM_INSET + PAGE_BESIDE_SIDEBAR;
		expect(sidebarGivesWay(least, { sidebar, peek: null })).toBe(false);
		expect(sidebarGivesWay(least - 1, { sidebar, peek: null })).toBe(true);
	});
});
