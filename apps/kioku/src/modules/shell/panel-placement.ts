/** Where the page panel sits in its pane: beside the page, or floating over the page's right edge */
export type TPanelPlacement = 'docked' | 'floating';

/** A page's column, `--w-page-column`: about 70 characters of body text inside the page's padding */
const PAGE_COLUMN = 804;

/**
 * The narrowest a page gets beside a docked panel: two thirds of its column, which keeps some 45 characters of body
 * text on a line. A side peek at its first width holds it.
 */
export const PAGE_MIN_BESIDE_PANEL = Math.round((PAGE_COLUMN * 2) / 3);

/**
 * Where the page panel `panelWidth` wide sits in a pane whose page and panel share `paneWidth`: docked while the page
 * keeps `PAGE_MIN_BESIDE_PANEL` beside it, else floating over the page, so the page never gets narrower than that
 */
export function panelPlacement(paneWidth: number, panelWidth: number): TPanelPlacement {
	return paneWidth - panelWidth >= PAGE_MIN_BESIDE_PANEL ? 'docked' : 'floating';
}
