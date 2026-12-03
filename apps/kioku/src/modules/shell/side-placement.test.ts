import { describe, expect, it } from 'vitest';
import {
	isPanelShown,
	sideForm,
	sidePlacement,
	type TPanelPane,
	type TSideForm,
	type TSidePlacement,
	type TSideSurfaceKind
} from './side-placement';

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

describe('sideForm', () => {
	it.each<[string, TSideSurfaceKind, TSidePlacement, TSideForm]>([
		['the panel, docked, as part of its page’s pane', 'panel', 'docked', 'inset'],
		['the peek, docked, as a card of its own beside the page’s', 'peek', 'docked', 'card'],
		['the panel, floating, as the floating card', 'panel', 'floating', 'floating'],
		['the peek, floating, as the same floating card', 'peek', 'floating', 'floating']
	])('should draw %s', (_, kind, placement, form) => {
		expect(sideForm(kind, placement)).toBe(form);
	});
});

describe('isPanelShown', () => {
	const BOTH = { tab: true, peek: true };
	it.each<[string, TPanelPane, Record<TPanelPane, boolean>, TSidePlacement | null, boolean]>([
		['the tab’s, open with no peek', 'tab', { tab: true, peek: false }, null, true],
		['no tab’s, closed', 'tab', { tab: false, peek: true }, null, false],
		['the tab’s beside a docked peek, a pane of its own', 'tab', BOTH, 'docked', true],
		['the peek’s, docked beside the tab’s', 'peek', BOTH, 'docked', true],
		['no tab’s under a floating peek, which covers its page', 'tab', BOTH, 'floating', false],
		['the floating peek’s, inside the peek', 'peek', BOTH, 'floating', true],
		['no peek’s with no peek open, though open', 'peek', BOTH, null, false],
		['no peek’s, closed, beside the tab’s', 'peek', { tab: true, peek: false }, 'docked', false]
	])('should show %s', (_, pane, open, peek, isShown) => {
		expect(isPanelShown(pane, open, peek)).toBe(isShown);
	});
});
