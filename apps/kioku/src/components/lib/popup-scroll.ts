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
