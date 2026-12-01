import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import React from 'react';
import type { TRowItem } from './row-window';

/**
 * Renders only the lines of a long view near the visible part of the page. The view scrolls with the page, a
 * database's own or one embedding it, so the virtualizer follows the nearest scrolling box above `boxRef`, with
 * the view's distance from that box's top as its margin, measured again whenever the page's content resizes.
 */
export function useVirtualRows(
	boxRef: React.RefObject<HTMLElement | null>,
	count: number,
	estimateSize: (index: number) => number
): TVirtualRows {
	const [scroller, setScroller] = React.useState<HTMLElement | null>(null);
	const [margin, setMargin] = React.useState(0);
	React.useLayoutEffect(() => {
		const box = boxRef.current;
		const parent = scrollParent(box);
		setScroller(parent);
		if (box == null || parent == null) {
			return;
		}
		const measure = (): void => {
			const top =
				box.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop;
			setMargin(Math.round(top));
		};
		measure();
		// Blocks above the view, such as other embedded views loading, move it down the page
		const observer = new ResizeObserver(measure);
		for (const child of parent.children) {
			observer.observe(child);
		}
		return () => observer.disconnect();
	}, [boxRef]);

	// The app doesn't use the React Compiler, and the virtualizer renders the view again when its lines change
	// eslint-disable-next-line react-hooks/incompatible-library
	const virtualizer = useVirtualizer<HTMLElement, HTMLElement>({
		count,
		getScrollElement: () => scroller,
		estimateSize,
		overscan: 12,
		scrollMargin: margin,
		// Off until the scrolling box is known. The virtualizer keeps the first offset it reads and scrolls the box to
		// it once attached, so a read before, as 0, would throw a page already scrolled down, such as to a view below
		// one still loading, back to its top.
		enabled: scroller != null,
		initialOffset: () => scroller?.scrollTop ?? 0
	});
	const items = virtualizer.getVirtualItems();
	const first = items[0];
	const last = items.at(-1);
	return {
		virtualizer,
		items,
		before: first == null ? 0 : first.start - margin,
		after: last == null ? 0 : virtualizer.getTotalSize() - (last.end - margin)
	};
}

export interface TVirtualRows {
	virtualizer: Virtualizer<HTMLElement, HTMLElement>;
	/** The lines to render, with their index into the view's lines */
	items: ReturnType<Virtualizer<HTMLElement, HTMLElement>['getVirtualItems']>;
	/** Room for the lines above and below the rendered ones, in px */
	before: number;
	after: number;
}

/**
 * Tells `onShow` the rows among `lines`, the rendered ones of `items`, as positions among all matching rows
 * with `end` exclusive, so the rows around them are fetched
 */
export function useShownRows(
	lines: readonly { index: number }[],
	items: readonly TRowItem[],
	onShow: (start: number, end: number) => void
): void {
	let start = Number.POSITIVE_INFINITY;
	let end = -1;
	for (const line of lines) {
		const item = items[line.index];
		if (item?.kind === 'row') {
			start = Math.min(start, item.index);
			end = Math.max(end, item.index + 1);
		}
	}
	React.useEffect(() => {
		if (end > start) {
			onShow(start, end);
		}
	}, [start, end, onShow]);
}

/** The nearest box above `element` that scrolls vertically */
function scrollParent(element: HTMLElement | null): HTMLElement | null {
	let current = element?.parentElement ?? null;
	while (current != null) {
		const { overflowY } = getComputedStyle(current);
		if (overflowY === 'auto' || overflowY === 'scroll') {
			return current;
		}
		current = current.parentElement;
	}
	return document.scrollingElement instanceof HTMLElement ? document.scrollingElement : null;
}
