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
 * How wide a side surface shows in a pane `paneWidth` wide: its own `surfaceWidth`, but never so wide that less than
 * `reserve` is left beside it. It always docks, so a narrow window narrows the page beside it, as Notion's does.
 */
export function sideWidth(paneWidth: number, surfaceWidth: number, reserve: number): number {
	return Math.max(0, Math.min(surfaceWidth, paneWidth - reserve));
}

/**
 * How wide the side peek shows in the room `roomWidth` wide it shares with the tab's card, `gap` apart: its page
 * `pageWidth` and its page panel `panelWidth`, beside the tab's page and the tab's panel `tabPanelWidth`. Where the
 * room is short, the tab's page narrows to `PAGE_BESIDE_SURFACE` and the peek's to `PEEK_BESIDE_PANEL` first, so both
 * headers' actions stay in reach, and the two panels then share what is left.
 */
export function sidePeekWidth(
	roomWidth: number,
	widths: { page: number; panel: number; tabPanel: number; gap: number }
): number {
	const { page, panel, tabPanel, gap } = widths;
	const beside = gap + PAGE_BESIDE_SURFACE;
	const share = Math.max(0, (roomWidth - beside - PEEK_BESIDE_PANEL) / 2);
	const least = Math.min(page, PEEK_BESIDE_PANEL) + Math.min(panel, share);
	return Math.max(
		sideWidth(roomWidth, page + panel, beside + tabPanel),
		sideWidth(roomWidth, least, beside)
	);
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
