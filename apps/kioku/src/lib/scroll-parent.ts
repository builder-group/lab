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
