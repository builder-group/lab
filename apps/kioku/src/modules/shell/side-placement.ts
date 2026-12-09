import React from 'react';

/** The page panes, each with a page panel of its own: the tab's card and the peek */
export type TPanelPane = 'tab' | 'peek';

/** What of the page beside a side surface stays in view at the least, so its header's actions can still be reached */
export const PAGE_BESIDE_SURFACE = 120;

/** What of a peek's page stays in view beside its page panel at the least: its bar, whose controls all stay in reach */
export const PEEK_BESIDE_PANEL = 280;

/**
 * What of the tab's page stays in view beside the side peek at the least, Notion's strip: the window's least width,
 * `min_inner_size` in Rust's `app/window.rs`, keeps it beside a peek at its first width, and a wider peek narrows to
 * keep it
 */
export const PAGE_BESIDE_PEEK = 240;

/** What of the tab's page stays in view beside the side peek while the sidebar shows; with less, the sidebar gives way */
const PAGE_BESIDE_PEEK_AND_SIDEBAR = 400;

/** The main area's inset around the tab's card, which holds the side peek, `Workbench`'s `pr-2`, and `pl-2` without the sidebar */
export const ROOM_INSET = 8;

/**
 * How wide a side surface shows in a pane `paneWidth` wide: its own `surfaceWidth`, but never so wide that less than
 * `reserve` is left beside it. It always docks, so a narrow window narrows the page beside it, as Notion's does.
 */
export function sideWidth(paneWidth: number, surfaceWidth: number, reserve: number): number {
	return Math.max(0, Math.min(surfaceWidth, paneWidth - reserve));
}

/**
 * How wide the side peek shows in the tab's card `cardWidth` wide, which it shares with the tab's page: its page
 * `page` and its page panel `panel`. The peek keeps its width, as Notion's does, while the tab's page narrows to its
 * strip, `PAGE_BESIDE_PEEK`; where the card is shorter still, the peek narrows, its page down to `PEEK_BESIDE_PANEL`
 * beside its panel, see `PagePane`. The tab's own panel gives the peek its place, see `ShellCx.showsPanel`.
 */
export function sidePeekWidth(cardWidth: number, widths: { page: number; panel: number }): number {
	return sideWidth(cardWidth, widths.page + widths.panel, PAGE_BESIDE_PEEK);
}

/**
 * What of the tab's card stays beside the sidebar at the least, without a side peek: 600px keeps 504px of a page's
 * text, about 65 characters a line, inside the 45 to 75 that read comfortably, where the page's own column holds about 75.
 * With less, the sidebar gives way: at its first width only in the narrowest windows the app allows, and sooner as the
 * person widens it.
 */
export const PAGE_BESIDE_SIDEBAR = 600;

/**
 * Whether the sidebar gives way in a window `windowWidth` wide while it shows at `sidebar` wide, as Notion's does: the
 * tab's card beside it would be narrower than `PAGE_BESIDE_SIDEBAR`, a page no longer comfortable to read, or, with a
 * side peek `peek` wide with its panel, the tab's page beside it would keep less than `PAGE_BESIDE_PEEK_AND_SIDEBAR`.
 * The sidebar gives way first and the tab's page narrows after it, see `sidePeekWidth`; `SidebarFrameCx.fit` collapses
 * it and brings it back.
 */
export function sidebarGivesWay(
	windowWidth: number,
	widths: { sidebar: number; peek: number | null }
): boolean {
	const { sidebar, peek } = widths;
	const room = windowWidth - sidebar - ROOM_INSET;
	if (peek == null) {
		return room < PAGE_BESIDE_SIDEBAR;
	}
	return room - peek < PAGE_BESIDE_PEEK_AND_SIDEBAR;
}

/**
 * How wide a side surface shows by `fit`, given the inner width of `pane`, followed as the window, the sidebar or a peek
 * changes it. The answer is state only when it changes, so resizing the window never renders the page anew; `fit`
 * keeps its identity while what it reads stays the same.
 */
export function useSideWidth(pane: HTMLElement | null, fit: (paneWidth: number) => number): number {
	const [width, setWidth] = React.useState(() => fit(Number.POSITIVE_INFINITY));
	React.useLayoutEffect(() => {
		const element = pane;
		if (element == null) {
			// Until the pane is in the document
			return;
		}
		// A new observation reports the pane's size once at the start, before the next paint
		const observer = new ResizeObserver(() => {
			const style = getComputedStyle(element);
			const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
			setWidth(fit(element.clientWidth - padding));
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [pane, fit]);
	return width;
}

/** The center peek's widest, Notion's */
export const CENTER_PEEK_MAX = 1000;
/** The center peek's least margin to the window's edges */
const CENTER_PEEK_MARGIN = 48;
/** How far the center peek's edge stays from the sidebar's, either side of it, so it never reads as cut against it */
const CENTER_PEEK_CLEAR = 24;

/**
 * Where the center peek sits in a window `windowWidth` wide beside a sidebar `sidebar` wide, 0 while hidden: its left
 * edge and width, and `scrim`, the left edge of the dim under it. Notion's center peek is a modal over the whole window,
 * the sidebar dimmed under it. Where the pane beside the sidebar holds it with room either side, it centers there,
 * clear of the sidebar, and dims only that pane, so it reads as the pane's and the sidebar stays as it was; where it
 * doesn't, it centers in the window, widens as needed to cover the sidebar's edge well past it, and dims the whole
 * window. Either way its edge never sits near the sidebar's, where it read as clipped, and it sits in the middle of
 * what it dims.
 */
export function centerPeekBox(
	windowWidth: number,
	sidebar: number
): { left: number; width: number; scrim: number } {
	const width = Math.max(0, Math.min(CENTER_PEEK_MAX, windowWidth - 2 * CENTER_PEEK_MARGIN));
	const pane = windowWidth - sidebar;
	if (sidebar === 0 || pane >= width + 2 * CENTER_PEEK_MARGIN) {
		return { left: sidebar + (pane - width) / 2, width, scrim: sidebar };
	}
	const covering = Math.min(
		windowWidth - 2 * CENTER_PEEK_MARGIN,
		Math.max(width, windowWidth - 2 * (sidebar - CENTER_PEEK_CLEAR))
	);
	return { left: (windowWidth - covering) / 2, width: covering, scrim: 0 };
}
