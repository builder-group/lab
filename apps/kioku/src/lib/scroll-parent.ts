/** The nearest ancestor of `element` that scrolls vertically, `null` when none does */
export function scrollParent(element: HTMLElement): HTMLElement | null {
	for (let parent = element.parentElement; parent != null; parent = parent.parentElement) {
		const { overflowY } = getComputedStyle(parent);
		if (overflowY === 'auto' || overflowY === 'scroll') {
			return parent;
		}
	}
	return null;
}

/**
 * The attribute of a scrolling box whose page keeps what shows in place while blocks above change height (the
 * editor's `holdScroll`), which a view's virtualizer in it leaves those changes to
 */
export const SCROLL_HELD = 'data-scroll-held';
