/** Where the page panel sits in its pane: beside the page, or floating over the page's right edge */
export type TPanelPlacement = 'docked' | 'floating';

/** A page's column, `--w-page-column`: about 70 characters of body text inside the page's padding */
const PAGE_COLUMN = 804;

/**
 * The narrowest a page gets beside a docked panel: two thirds of its column, which keeps some 45 characters of body
 * text on a line. A side peek at its first width holds it.
 */
export const PAGE_MIN_BESIDE_PANEL = Math.round((PAGE_COLUMN * 2) / 3);

/** A floating panel's margin from the pane's edges */
export const FLOATING_INSET = 8;

/** Where the page panel sits in its pane, and how wide it shows */
export interface TPanelFit {
	placement: TPanelPlacement;
	width: number;
}

/**
 * Where the page panel `panelWidth` wide sits in a pane whose page and panel share `paneWidth`: docked while the page
 * keeps `PAGE_MIN_BESIDE_PANEL` beside it, else floating over the page, so the page never gets narrower than that. A
 * floating panel keeps inside a pane narrower than it, such as a narrow peek.
 */
export function panelFit(paneWidth: number, panelWidth: number): TPanelFit {
	if (paneWidth - panelWidth >= PAGE_MIN_BESIDE_PANEL) {
		return { placement: 'docked', width: panelWidth };
	}
	return {
		placement: 'floating',
		width: Math.max(0, Math.min(panelWidth, paneWidth - 2 * FLOATING_INSET))
	};
}
