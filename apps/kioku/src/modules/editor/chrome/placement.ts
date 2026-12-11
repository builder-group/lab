/**
 * Where editor popovers go. They stay inside the content area, the page's scrolling panel below the top bar, so
 * they never cover the tab strip, the top bar or the sidebar, and they open beside what they act on, never over it.
 */

/** A box in viewport coordinates */
export interface TBox {
	top: number;
	bottom: number;
	left: number;
	right: number;
}

/** From the edges of the content area */
export const POPOVER_EDGE = 8;

/**
 * The content area around `element`, inset by `POPOVER_EDGE`: the nearest scrolling ancestor, which for a page is
 * the panel below the top bar, or the window when there is none
 */
export function contentBounds(element: Element | null): TBox {
	return areaBounds(contentArea(element));
}

/**
 * The content area below the top of the editor `frame`, so a popover there never covers what is above the page's
 * text: its title and properties
 */
export function belowHeader(frame: Element | null): TBox {
	const bounds = contentBounds(frame);
	const top = frame?.getBoundingClientRect().top ?? bounds.top;
	return { ...bounds, top: Math.max(bounds.top, top) };
}

/** A content area's box inset by `POPOVER_EDGE`, or the window's when there is none */
function areaBounds(area: Element | null): TBox {
	const rect = area?.getBoundingClientRect() ?? {
		top: 0,
		left: 0,
		bottom: window.innerHeight,
		right: window.innerWidth
	};
	return {
		top: Math.max(0, rect.top) + POPOVER_EDGE,
		bottom: Math.min(window.innerHeight, rect.bottom) - POPOVER_EDGE,
		left: Math.max(0, rect.left) + POPOVER_EDGE,
		right: Math.min(window.innerWidth, rect.right) - POPOVER_EDGE
	};
}

/**
 * The content area around `element`, for Base UI's `collisionBoundary`, none for what is in a popover, such as a table
 * cell's field, which is over the content rather than in it. What scrolls only sideways, such as a table, isn't one,
 * and says `overflow-y: hidden`, as a browser reads `auto` for it otherwise.
 */
export function contentArea(element: Element | null): HTMLElement | null {
	let node = element?.parentElement ?? null;
	while (node != null && node.dataset['slot'] !== 'popover') {
		const { overflowY } = getComputedStyle(node);
		if (overflowY === 'auto' || overflowY === 'scroll') {
			return node;
		}
		node = node.parentElement;
	}
	return null;
}

/**
 * A popover at a line of text, like the / menu: below the line, and above it only when less than `minBelow` is
 * free below and more is free above. It is shortened to the room it has, so it never covers the line or leaves
 * `bounds`. `edge` is the popover's top when below, its bottom when above.
 */
export function placeAtLine(
	line: { top: number; bottom: number; left: number },
	bounds: TBox,
	size: { width: number; maxHeight: number; minBelow: number; gap: number }
): TLinePlacement {
	const roomBelow = bounds.bottom - line.bottom - size.gap;
	const roomAbove = line.top - size.gap - bounds.top;
	const isAbove = roomBelow < size.minBelow && roomAbove > roomBelow;
	const room = Math.max(0, isAbove ? roomAbove : roomBelow);
	return {
		isAbove,
		edge: isAbove ? line.top - size.gap : line.bottom + size.gap,
		left: clamp(line.left, bounds.left, bounds.right - size.width),
		maxHeight: Math.min(size.maxHeight, room)
	};
}

export interface TLinePlacement {
	isAbove: boolean;
	/** The popover's top when it is below the line, its bottom when above, in viewport coordinates */
	edge: number;
	left: number;
	maxHeight: number;
}

/** The block menu's width, its full height with Turn into, Color and the Last edited foot, and its gap to the handle */
export const BLOCK_MENU = { width: 260, height: 368, gap: 6 };

/**
 * Whether the block menu fits left of the handle, like Notion's, where it covers neither the block nor the
 * sidebar. Otherwise it goes below or above the block, starting at the handle.
 */
export function fitsLeftOf(handle: TBox, bounds: TBox, width: number, gap: number): boolean {
	return handle.left - gap - width >= bounds.left;
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(value, Math.max(min, max)));
}
