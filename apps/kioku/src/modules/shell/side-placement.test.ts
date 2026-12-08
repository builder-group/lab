import { describe, expect, it } from 'vitest';
import {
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
	it.each<[string, number, number, number | null, boolean]>([
		['a wide window keeps the sidebar beside the peek', 1800, 240, 560, false],
		['a laptop window keeps it while the page keeps its room', 1280, 240, 560, false],
		['a narrow window gives its room to the peek', 1000, 240, 560, true],
		['a wider peek takes it sooner', 1280, 240, 800, true],
		['a window without a peek keeps it beside a readable page', 1000, 240, null, false],
		['a window too narrow for it and a readable page gives way', 840, 240, null, true],
		['a wider sidebar gives way sooner', 900, 330, null, true]
	])('should answer whether %s', (_, window, sidebar, peek, gives) => {
		expect(sidebarGivesWay(window, { sidebar, peek })).toBe(gives);
	});

	it('should keep a readable page at the threshold without a peek', () => {
		const sidebar = 240;
		const least = sidebar + ROOM_INSET + PAGE_BESIDE_SIDEBAR;
		expect(sidebarGivesWay(least, { sidebar, peek: null })).toBe(false);
		expect(sidebarGivesWay(least - 1, { sidebar, peek: null })).toBe(true);
	});
});
