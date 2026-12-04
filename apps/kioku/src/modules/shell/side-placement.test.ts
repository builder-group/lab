import { describe, expect, it } from 'vitest';
import {
	isPanelShown,
	PAGE_BESIDE_PEEK,
	PAGE_BESIDE_SURFACE,
	PEEK_BESIDE_PANEL,
	sidebarGivesWay,
	sidePeekWidth,
	sideWidth,
	type TPanelPane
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
	const WIDTHS = { sidebar: 240, peek: 560, tabPanel: 0, gap: 8 };
	it.each<[string, number, Partial<typeof WIDTHS>, boolean]>([
		['a wide window keeps the sidebar beside the peek', 1800, {}, false],
		['a laptop window keeps it while the page keeps its room', 1280, {}, false],
		['a narrow window gives its room to the peek', 1000, {}, true],
		['a wider peek takes it sooner', 1280, { peek: 800 }, true],
		['the tab’s panel takes room too', 1280, { tabPanel: 320 }, true]
	])('should answer whether %s', (_, window, widths, gives) => {
		expect(sidebarGivesWay(window, { ...WIDTHS, ...widths })).toBe(gives);
	});
});

describe('isPanelShown', () => {
	const BOTH = { tab: true, peek: true };
	it.each<[string, TPanelPane, Record<TPanelPane, boolean>, boolean, boolean]>([
		['the tab’s, open with no peek', 'tab', { tab: true, peek: false }, false, true],
		['no tab’s, closed', 'tab', { tab: false, peek: true }, false, false],
		['the tab’s beside a peek, each in its own pane', 'tab', BOTH, true, true],
		['the peek’s beside the tab’s', 'peek', BOTH, true, true],
		['no peek’s with no peek open, though open', 'peek', BOTH, false, false],
		['no peek’s, closed, beside the tab’s', 'peek', { tab: true, peek: false }, true, false]
	])('should show %s', (_, pane, open, isPeekOpen, isShown) => {
		expect(isPanelShown(pane, open, isPeekOpen)).toBe(isShown);
	});
});
