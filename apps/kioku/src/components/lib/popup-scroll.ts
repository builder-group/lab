/*
 * Popups never scroll the page. `element.focus()` and `scrollIntoView` scroll every scrolling ancestor, so a field
 * focused before its popup is placed, or a highlighted row near the window's edge, would move the page under the
 * popup. These do the same within the popup only.
 */

/** A ref that focuses a field once it mounts, as `autoFocus` does, without scrolling anything */
export function focusOnMount(element: HTMLElement | null): void {
	element?.focus({ preventScroll: true });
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
 * fits. Every list that is cut to the room it has ends this way: submenus, a picker, a popup placed by hand, the
 * emoji grid. `rows` finds the rows, the library's `Row`s unless a list draws its own, such as the emoji grid's.
 */
export function wholeRowsHeight(list: HTMLElement, room: number, rows: string = ROWS): number {
	if (list.scrollHeight <= room) {
		return list.scrollHeight;
	}
	const inset = parseFloat(getComputedStyle(list).paddingBottom) || 0;
	let height: number | null = null;
	for (const row of list.querySelectorAll<HTMLElement>(rows)) {
		const bottom = topWithin(row, list) + row.offsetHeight;
		if (bottom + inset > room) {
			break;
		}
		height = bottom + inset;
	}
	return height ?? room;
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
