import React from 'react';

/*
 * Popups never scroll the page. `element.focus()` and `scrollIntoView` scroll every scrolling ancestor, so a field
 * focused before its popup is placed, or a highlighted row near the window's edge, would move the page under the
 * popup. These do the same within the popup only.
 */

/** A ref that focuses a field once it mounts, as `autoFocus` does, without scrolling anything */
export function focusOnMount(element: HTMLElement | null): void {
	if (element != null) {
		focusInPlace(element);
	}
}

/** Focuses `element` without scrolling anything, an editor whose caret is out of view too, see `keepScroll` */
export function focusInPlace(element: HTMLElement, options: FocusOptions = {}): void {
	keepScroll(element, () => element.focus({ ...options, preventScroll: true }));
}

/**
 * Runs `act`, which focuses something in `element`, and puts back what that scrolled before the frame paints. WebKit
 * scrolls an editable element's selection into view on `focus`, whatever `preventScroll` says.
 */
export function keepScroll(element: Element, act: () => void): void {
	const places: { box: Element; top: number; left: number }[] = [];
	for (let box = element.parentElement; box != null; box = box.parentElement) {
		places.push({ box, top: box.scrollTop, left: box.scrollLeft });
	}
	act();
	for (const { box, top, left } of places) {
		if (box.scrollTop !== top) {
			box.scrollTop = top;
		}
		if (box.scrollLeft !== left) {
			box.scrollLeft = left;
		}
	}
}

/** Scrolls `list` so `row` shows in it, as `scrollIntoView({ block: 'nearest' })` would, scrolling nothing else */
export function scrollIntoList(list: HTMLElement | null, row: Element | null | undefined): void {
	if (list == null || !(row instanceof HTMLElement)) {
		return;
	}
	const listBox = list.getBoundingClientRect();
	const rowBox = row.getBoundingClientRect();
	if (rowBox.top < listBox.top) {
		list.scrollTop -= listBox.top - rowBox.top;
	} else if (rowBox.bottom > listBox.bottom) {
		list.scrollTop += rowBox.bottom - listBox.bottom;
	}
}

/**
 * The height that shows `list`, a scrolling box of rows, in `room` down to its last whole row, with its own bottom
 * inset under it, so no row shows cut in half and a group's label never comes last. The whole list's height where it
 * fits. Every list that is cut to the room it has ends this way, see `useWholeRowLists`. `rows` finds the rows, the
 * library's `Row`s unless a list draws its own, such as the emoji grid's.
 */
export function wholeRowsHeight(list: HTMLElement, room: number, rows: string = ROWS): number {
	if (list.scrollHeight <= room) {
		return list.scrollHeight;
	}
	const inset = parseFloat(getComputedStyle(list).paddingBottom) || 0;
	const bottoms = Array.from(
		list.querySelectorAll<HTMLElement>(rows),
		(row) => topWithin(row, list) + row.offsetHeight
	);
	return wholeRowsEnd(bottoms, inset, room) ?? room;
}

/**
 * Where a list cut to `room` ends on its last whole row: the bottom of the last row, of rows whose bottoms are
 * `bottoms` in order, that fits with the list's bottom `inset` under it, plus the inset. `null` when not even the first
 * fits.
 */
export function wholeRowsEnd(
	bottoms: readonly number[],
	inset: number,
	room: number
): number | null {
	let end: number | null = null;
	for (const bottom of bottoms) {
		if (bottom + inset > room) {
			break;
		}
		end = bottom + inset;
	}
	return end;
}

/**
 * A ref for a popup's surface that ends every list scrolling inside it on its last whole row, whatever cuts the list
 * short: the popup's own height, the window's room or a height of the list's own. Every popup of the library takes it,
 * a menu, a popover, a select, a picker and a surface placed by hand, so no list in a popup can show a row cut in half,
 * such as the `/` menu above its foot or an option picker above Edit property. It measures again as the rows or the
 * room change. A list that ends itself on whole rows, by a `max-height` it sets inline, such as a submenu placed by
 * `placeSubmenu`, is left to it.
 */
export function useWholeRowLists(): (surface: HTMLElement | null) => (() => void) | undefined {
	return React.useCallback((surface: HTMLElement | null) => {
		if (surface == null) {
			return undefined;
		}
		const fit = (): void => fitWholeRows(surface);
		const rows = new MutationObserver(fit);
		rows.observe(surface, { childList: true, subtree: true, characterData: true });
		const room = new ResizeObserver(fit);
		room.observe(surface);
		fit();
		return () => {
			rows.disconnect();
			room.disconnect();
		};
	}, []);
}

/** Caps each list that scrolls inside `surface` at its last whole row, see `useWholeRowLists` */
function fitWholeRows(surface: HTMLElement): void {
	const lists = new Set<HTMLElement>();
	const seen = new Set<Element>();
	for (const row of surface.querySelectorAll(ROWS)) {
		// The nearest box that scrolls its rows, past one that scrolls but has room for them all, such as a select's list
		// inside its scrolling popup
		for (let node = row.parentElement; node != null && !seen.has(node); node = node.parentElement) {
			seen.add(node);
			if (isRowScroller(node)) {
				lists.add(node);
				break;
			}
			if (node === surface) {
				break;
			}
		}
	}
	for (const list of lists) {
		capAtWholeRow(list);
	}
}

function isRowScroller(element: HTMLElement): boolean {
	const { overflowY } = getComputedStyle(element);
	return (
		(overflowY === 'auto' || overflowY === 'scroll') &&
		(element.scrollHeight > element.clientHeight + 1 ||
			element.dataset['wholeRows'] != null ||
			element.style.clipPath !== '')
	);
}

function capAtWholeRow(list: HTMLElement): void {
	const own = list.dataset['wholeRows'];
	if (list.style.maxHeight !== '' && list.style.maxHeight !== `${own}px`) {
		// Its own `max-height`, such as a submenu's, which ends on a whole row itself
		delete list.dataset['wholeRows'];
	} else {
		const scrolled = list.scrollTop;
		if (own != null) {
			list.style.maxHeight = '';
			delete list.dataset['wholeRows'];
		}
		const room = list.clientHeight;
		if (list.scrollHeight > room + 1) {
			// Whole hundredths, so the `max-height` reads back as written
			const height = Math.round(wholeRowsHeight(list, room) * 100) / 100;
			if (height < room - 0.5) {
				list.style.maxHeight = `${String(height)}px`;
				list.dataset['wholeRows'] = String(height);
			}
		}
		list.scrollTop = scrolled;
	}
	clipBottomInset(list);
}

/**
 * Keeps the bottom inset of a list that scrolls empty, as it is at the list's end. A list cut on its last whole row
 * shows its inset under that row, where the next row starts: a chip or a fill there would show as a sliver of a row.
 */
function clipBottomInset(list: HTMLElement): void {
	const inset = parseFloat(getComputedStyle(list).paddingBottom) || 0;
	const isCut = list.scrollHeight > list.clientHeight + 1;
	list.style.clipPath = isCut && inset > 0 ? `inset(0 0 ${String(inset)}px 0)` : '';
}

/**
 * Scrolls `list` so `row` shows whole and about in its middle, its top on a row's edge, so the list opens on whole rows,
 * such as a picker on its chosen value
 */
export function scrollToMiddle(list: HTMLElement, row: HTMLElement): void {
	const top = topWithin(row, list);
	const first = list.querySelector<HTMLElement>(ROWS);
	const start = first != null ? topWithin(first, list) : 0;
	const height = row.offsetHeight;
	if (height === 0) {
		return;
	}
	const rows = Math.round((top - (list.clientHeight - height) / 2 - start) / height);
	const max = list.scrollHeight - list.clientHeight;
	list.scrollTop = rows <= 0 ? 0 : Math.min(max, start + rows * height);
}

// The rows of a floating list, each the library's `Row`
const ROWS = '.list-row, [role="option"]';

/** `element`'s top within `box`'s content, as laid out, whatever `box` has scrolled and however it is scaled */
function topWithin(element: HTMLElement, box: HTMLElement): number {
	let top = 0;
	for (let node: HTMLElement | null = element; node != null && node !== box;) {
		top += node.offsetTop;
		const parent: Element | null = node.offsetParent;
		if (!(parent instanceof HTMLElement) || !box.contains(parent)) {
			// `box` isn't positioned, so the offsets so far count from a parent of both
			return parent === box.offsetParent ? top - box.offsetTop - box.clientTop : top;
		}
		node = parent;
	}
	return top;
}
