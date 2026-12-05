import React from 'react';

/** The side surfaces: the page panel, which describes the page of its pane, and the side peek, another page */
export type TSideSurfaceKind = 'panel' | 'peek';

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
export const PAGE_BESIDE_PEEK_AND_SIDEBAR = 400;

/** The main area's inset around the room the tab's card and the side peek share, `Workbench`'s `pr-2`, and `pl-2` without the sidebar */
export const ROOM_INSET = 8;

/**
 * How wide a side surface shows in a pane `paneWidth` wide: its own `surfaceWidth`, but never so wide that less than
 * `reserve` is left beside it. It always docks, so a narrow window narrows the page beside it, as Notion's does.
 */
export function sideWidth(paneWidth: number, surfaceWidth: number, reserve: number): number {
	return Math.max(0, Math.min(surfaceWidth, paneWidth - reserve));
}

/**
 * How wide the side peek shows in the room `roomWidth` wide it shares with the tab's card, `gap` apart: its page
 * `pageWidth` and its page panel `panelWidth`, beside the tab's page and the tab's panel `tabPanelWidth`. The peek
 * keeps its width, as Notion's does, while the tab's page narrows to its strip, `PAGE_BESIDE_PEEK`. Where the room is
 * shorter still, the peek's page narrows to `PEEK_BESIDE_PANEL`, so both headers' actions stay in reach, and the two
 * panels then share what is left.
 */
export function sidePeekWidth(
	roomWidth: number,
	widths: { page: number; panel: number; tabPanel: number; gap: number }
): number {
	const { page, panel, tabPanel, gap } = widths;
	const beside = gap + PAGE_BESIDE_PEEK;
	const share = Math.max(0, (roomWidth - beside - PEEK_BESIDE_PANEL) / 2);
	const least = Math.min(page, PEEK_BESIDE_PANEL) + Math.min(panel, share);
	return Math.max(
		sideWidth(roomWidth, page + panel, beside + tabPanel),
		sideWidth(roomWidth, least, beside)
	);
}

/**
 * What of the tab's card stays beside the sidebar at the least, without a side peek: 600px keeps 504px of a page's
 * text, about 65 characters a line, inside the 45 to 75 that read comfortably, where the page's own column is 708px.
 * With less, the sidebar gives way: at its first width only in the narrowest windows the app allows, and sooner as the
 * person widens it.
 */
export const PAGE_BESIDE_SIDEBAR = 600;

/**
 * Whether the sidebar gives way in a window `windowWidth` wide while it shows at `sidebar` wide, as Notion's does: the
 * tab's card beside it would be narrower than `PAGE_BESIDE_SIDEBAR`, a page no longer comfortable to read, or, with a
 * side peek `peek.width` wide with its panel and `peek.gap` apart, the tab's page and its panel `peek.tabPanel` beside
 * it would keep less than `PAGE_BESIDE_PEEK_AND_SIDEBAR`. The sidebar gives way first and the tab's page narrows after
 * it, see `sidePeekWidth`; `ShellCx.fitSidebar` collapses it and brings it back.
 */
export function sidebarGivesWay(
	windowWidth: number,
	widths: { sidebar: number; peek: TPeekRoom | null }
): boolean {
	const { sidebar, peek } = widths;
	const room = windowWidth - sidebar - ROOM_INSET;
	if (peek == null) {
		return room < PAGE_BESIDE_SIDEBAR;
	}
	return room - peek.gap - peek.width - peek.tabPanel < PAGE_BESIDE_PEEK_AND_SIDEBAR;
}

/** What a side peek takes of the room beside the sidebar: its width with its panel, its gap and the tab's panel */
export interface TPeekRoom {
	width: number;
	gap: number;
	tabPanel: number;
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
