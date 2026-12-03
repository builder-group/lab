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
	pane: React.RefObject<HTMLElement | null>,
	surfaceWidth: number,
	fit: (paneWidth: number, surfaceWidth: number) => TSideFit
): TSideFit {
	const [answer, setAnswer] = React.useState<TSideFit>({
		placement: 'docked',
		width: surfaceWidth
	});
	React.useLayoutEffect(() => {
		const element = pane.current;
		if (element == null) {
			return;
		}
		const measure = (): void => {
			const style = getComputedStyle(element);
			const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
			const next = fit(element.clientWidth - padding, surfaceWidth);
			setAnswer((current) =>
				current.placement === next.placement && current.width === next.width ? current : next
			);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [pane, surfaceWidth, fit]);
	return answer;
}
