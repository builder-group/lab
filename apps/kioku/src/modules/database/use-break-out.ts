import React from 'react';

/**
 * A wide view runs past the text column to the right edge of the area that scrolls, as Notion's do, so more of its
 * columns show while its first stays in line with the text: a board in a page, and a full-page database's table.
 * One in a column of a page stays inside it. `end` is the room it leaves at the edge: a board's last column gets
 * some, and a table meets the edge, open there as Notion's is. Answers the view's style.
 */
export function useBreakOut(
	ref: React.RefObject<HTMLElement | null>,
	isOn: boolean,
	end = BREAK_OUT_END
): React.CSSProperties | undefined {
	const [room, setRoom] = React.useState(0);
	React.useLayoutEffect(() => {
		const board = ref.current;
		// Note: a page's columns are blocks of the editor's `column` kind
		if (!isOn || board == null || board.closest('[data-kind="column"]') != null) {
			return;
		}
		let area = board.parentElement;
		while (area != null && !['auto', 'scroll'].includes(getComputedStyle(area).overflowY)) {
			area = area.parentElement;
		}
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

// The room a view that runs to the edge leaves after its end
const BREAK_OUT_END = 24;
