import React from 'react';

/**
 * Where a side surface, the page panel or the side peek, sits beside the page it shares its pane with: docked, the
 * page narrowing to make room, or floating over the page's right edge, the page keeping its width under it
 */
export type TSidePlacement = 'docked' | 'floating';

/**
 * The one rule for every side surface: it docks only if the page beside it keeps at least `columnWidth`, a page's
 * normal column, once the surface's own `surfaceWidth` is taken from the `paneWidth` the two share; otherwise it
 * floats. So a surface never squashes a page's text. A full-width page has the same baseline: it narrows beside a
 * docked surface, never below a normal page's column.
 */
export function sidePlacement(
	paneWidth: number,
	columnWidth: number,
	surfaceWidth: number
): TSidePlacement {
	return paneWidth - surfaceWidth >= columnWidth ? 'docked' : 'floating';
}

/** The side surfaces: the page panel, which describes the page of its pane, and the side peek, another page */
export type TSideSurfaceKind = 'panel' | 'peek';

/**
 * How a side surface looks where it sits. Floating, both are the same card, below their pane's header. Docked, they
 * differ because they are different things: the panel describes its page, so it is an `inset` of that page's pane,
 * behind a separator the pane's full height; the peek is another page, so it is a `card` of its own beside the page's,
 * a pane like it.
 */
export type TSideForm = 'floating' | 'inset' | 'card';

/** A side surface's form where it sits, see `TSideForm` */
export function sideForm(kind: TSideSurfaceKind, placement: TSidePlacement): TSideForm {
	if (placement === 'floating') {
		return 'floating';
	}
	return kind === 'panel' ? 'inset' : 'card';
}

/** The page panes, each with a page panel of its own: the tab's card and the peek */
export type TPanelPane = 'tab' | 'peek';

/**
 * Whether the page panel of `pane` shows, given whether each pane's is open and where the peek sits over the tab's
 * page, `null` while no peek is open. Two floating surfaces never share a place: a floating peek, the center peek
 * included, covers the tab's page, so the tab's panel waits under it, still open, and shows again once the peek
 * closes. A docked peek is a pane of its own beside the tab's card, so both panes show theirs.
 */
export function isPanelShown(
	pane: TPanelPane,
	open: Readonly<Record<TPanelPane, boolean>>,
	peek: TSidePlacement | null
): boolean {
	if (!open[pane]) {
		return false;
	}
	return pane === 'peek' ? peek != null : peek !== 'floating';
}

/** A floating surface's margin from its pane's right and bottom edges, and from its header */
export const FLOATING_INSET = 8;

/** A page's normal column, the width of a page that isn't full width: `--w-page-column`, read once */
export function pageColumnWidth(): number {
	if (columnWidth == null) {
		const token = getComputedStyle(document.documentElement).getPropertyValue('--w-page-column');
		columnWidth = Number.parseFloat(token);
	}
	return columnWidth;
}

let columnWidth: number | null = null;

/** Where a side surface sits, and how wide it shows there */
export interface TSideFit {
	placement: TSidePlacement;
	width: number;
}

/**
 * Where a side surface `surfaceWidth` wide fits in `pane`, by `fit` from the pane's inner width, followed as the
 * window, the sidebar or a peek changes it. The answer is state only when it changes, so resizing the window never
 * renders the page anew.
 */
export function useSideFit(
	pane: HTMLElement | null,
	surfaceWidth: number,
	fit: (paneWidth: number, surfaceWidth: number) => TSideFit
): TSideFit {
	const [answer, setAnswer] = React.useState<TSideFit>({
		placement: 'docked',
		width: surfaceWidth
	});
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
			const next = fit(element.clientWidth - padding, surfaceWidth);
			setAnswer((current) =>
				current.placement === next.placement && current.width === next.width ? current : next
			);
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [pane, surfaceWidth, fit]);
	return answer;
}
