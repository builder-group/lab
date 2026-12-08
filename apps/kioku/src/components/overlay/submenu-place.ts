import React from 'react';
import { wholeRowsHeight } from '../lib';

/**
 * Where a submenu sits beside its row and how tall it is, one rule for `MenuSubContent`, `PopoverSubContent` and
 * `ListSubmenu`, given where its top is level with its row, `levelTop`, and its whole height:
 *
 * - It opens level with its row, its first row beside it, while at least `SUBMENU_LEVEL_ROWS` of its rows fit below
 *   that, so the pointer that opened it lands on its first rows. Where it doesn't fit whole there, it ends on its last
 *   whole row inside the window and scrolls.
 * - With less room below, it slides up as far as it needs to show whole, as AppKit's do, and only what is taller than
 *   the window scrolls, ending on a whole row too.
 *
 * Coordinates are the window's; `wholeRows` is the list's height that ends on a whole row in the room given.
 */
export function placeSubmenu(options: TSubmenuPlaceOptions): TSubmenuPlace {
	const { levelTop, height, rowHeight, windowHeight, wholeRows } = options;
	const bottom = windowHeight - SUBMENU_EDGE;
	const level = Math.max(SUBMENU_EDGE, levelTop);
	if (level + height <= bottom) {
		return { top: level, maxHeight: null };
	}
	const below = bottom - level;
	if (below >= SUBMENU_LEVEL_ROWS * rowHeight) {
		return { top: level, maxHeight: wholeRows(below) };
	}
	const room = bottom - SUBMENU_EDGE;
	if (height <= room) {
		return { top: bottom - height, maxHeight: null };
	}
	const capped = wholeRows(room);
	return { top: bottom - capped, maxHeight: capped };
}

export interface TSubmenuPlaceOptions {
	/** Where its top sits level with its row */
	levelTop: number;
	/** Its whole height, every row shown */
	height: number;
	/** One of its rows' height */
	rowHeight: number;
	windowHeight: number;
	wholeRows: (room: number) => number;
}

export interface TSubmenuPlace {
	top: number;
	/** `null` where it shows whole */
	maxHeight: number | null;
}

/** How many of a submenu's rows must fit below its row for it to open level with the row rather than slide up */
export const SUBMENU_LEVEL_ROWS = 6;

/** How far a submenu keeps from the window's edges */
export const SUBMENU_EDGE = 12;

/**
 * Base UI's placement of `MenuSubContent` and `PopoverSubContent`: beside the menu, flipped to its other side where the
 * window has no room, and slid along it, never past the window's edges. `placeSubmenu`'s height keeps it level with its
 * row, so Base UI slides only the submenu the rule slides.
 */
export const SUBMENU_COLLISIONS = {
	side: 'flip',
	align: 'shift',
	fallbackAxisSide: 'none'
} as const;

/**
 * A ref for a Base UI submenu's popup, which caps its height by `placeSubmenu` from its row, `row`, as it opens and as
 * the window resizes. `list` is the box that scrolls inside the popup, the popup itself when it scrolls.
 */
export function useSubmenuHeight(
	row: React.RefObject<HTMLElement | null>,
	list: (popup: HTMLElement) => HTMLElement
): (popup: HTMLElement | null) => (() => void) | undefined {
	return React.useCallback(
		(popup: HTMLElement | null) => {
			if (popup == null) {
				return undefined;
			}
			const fit = (): void => {
				const at = row.current;
				if (at == null || !popup.isConnected) {
					return;
				}
				const scroller = list(popup);
				const rowHeight = scroller.querySelector<HTMLElement>('.list-row')?.offsetHeight ?? 0;
				const inset = parseFloat(getComputedStyle(scroller).paddingTop) || 0;
				const { maxHeight } = placeSubmenu({
					// Its first row level with its row, see `SUBMENU_OFFSET`
					levelTop: at.getBoundingClientRect().top - inset,
					height: scroller.scrollHeight,
					rowHeight,
					windowHeight: window.innerHeight,
					wholeRows: (room) => wholeRowsHeight(scroller, room)
				});
				popup.style.maxHeight = maxHeight == null ? 'none' : `${maxHeight}px`;
			};
			fit();
			window.addEventListener('resize', fit);
			return () => window.removeEventListener('resize', fit);
		},
		[row, list]
	);
}
