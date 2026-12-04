import React from 'react';

/** The side surfaces: the page panel, which describes the page of its pane, and the side peek, another page */
export type TSideSurfaceKind = 'panel' | 'peek';

/** The page panes, each with a page panel of its own: the tab's card and the peek */
export type TPanelPane = 'tab' | 'peek';

/**
 * Whether the page panel of `pane` shows, given whether each pane's is open and whether a peek is open. Side surfaces
 * always dock, as Notion's do, so the tab's panel and the peek's each keep their own pane and never cover each other.
 */
export function isPanelShown(
	pane: TPanelPane,
	open: Readonly<Record<TPanelPane, boolean>>,
	isPeekOpen: boolean
): boolean {
	return open[pane] && (pane === 'tab' || isPeekOpen);
}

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
 * Whether the sidebar gives way to the side peek in a window `windowWidth` wide, as Notion's does: while it shows at
 * `sidebar` wide, the tab's page and its panel `tabPanel` beside the peek, `peek` wide with its panel and `gap` apart,
 * would keep less than `PAGE_BESIDE_PEEK_AND_SIDEBAR`. The sidebar gives way first and the tab's page narrows after it,
 * see `sidePeekWidth`; `ShellCx.fitSidebarToPeek` collapses it and brings it back.
 */
export function sidebarGivesWay(
	windowWidth: number,
	widths: { sidebar: number; peek: number; tabPanel: number; gap: number }
): boolean {
	const { sidebar, peek, tabPanel, gap } = widths;
	const room = windowWidth - sidebar - ROOM_INSET;
	return room - gap - peek - tabPanel < PAGE_BESIDE_PEEK_AND_SIDEBAR;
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
