import React from 'react';
import { isNestedInBlock } from '../editor';

/**
 * A wide view runs past the text column to the right edge of the page's layout, else of the area that scrolls, as
 * Notion's do, so more of its columns show while its first stays in line with the text: a table or a board at a page's
 * top level, and a full-page database's table. One inside another block of a page, such as a callout, a toggle or a
 * column, stays inside it and scrolls sideways there, as Notion's does. `end` is the room it leaves at the edge: a
 * board's last column gets some, and a table meets the edge, open there as Notion's is. Answers the view's style.
 */
export function useBreakOut(
	ref: React.RefObject<HTMLElement | null>,
	isOn: boolean,
	end = BREAK_OUT_END
): React.CSSProperties | undefined {
	const [room, setRoom] = React.useState(0);
	React.useLayoutEffect(() => {
		const board = ref.current;
		if (!isOn || board == null || isNestedInBlock(board)) {
			return;
		}
		// A page's layout, which is wider than its scroll area beside a side peek, else the area that scrolls
		const area = board.closest<HTMLElement>('[data-page-layout]') ?? scrollArea(board);
		const parent = board.parentElement;
		if (area == null || parent == null) {
			return;
		}
		const measure = (): void => {
			const right = area.getBoundingClientRect().left + area.clientWidth;
			// Where the parent's content ends, inside its padding, such as a database page's column
			const end =
				parent.getBoundingClientRect().right - parseFloat(getComputedStyle(parent).paddingRight);
			setRoom(Math.max(0, Math.floor(right - end)));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(area);
		observer.observe(parent);
		return () => observer.disconnect();
	}, [ref, isOn]);
	return room > 0 ? { marginRight: -room, paddingRight: end } : undefined;
}

/** The nearest ancestor of `element` that scrolls down */
function scrollArea(element: HTMLElement): HTMLElement | null {
	let area = element.parentElement;
	while (area != null && !['auto', 'scroll'].includes(getComputedStyle(area).overflowY)) {
		area = area.parentElement;
	}
	return area;
}

// The room a view that runs to the edge leaves after its end
const BREAK_OUT_END = 24;
