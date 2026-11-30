import React from 'react';

/**
 * Where focus goes when a popover or dialog closes, such as Trash or ⌘K: back to what had it before, such as the page's
 * text, like Notion's. Without it focus lands on the popover's trigger, which keeps its focus ring after Escape and
 * holds it across pages. `remember` runs as the popover opens, before it takes focus; `finalFocus` is the popup's.
 *
 * Focus comes back with a ring only when it had one before, so the popover was reached by keyboard. Base UI gives
 * focus back with a ring after any close by key, Escape included, so a sidebar row clicked before opening the
 * popover would light up; `finalFocus` therefore focuses the element itself and tells Base UI to leave focus alone.
 */
export function useFocusReturn(): {
	remember: () => void;
	/** Leaves focus with nothing on close, such as once the popup opened a page */
	forget: () => void;
	finalFocus: () => HTMLElement | boolean;
} {
	const beforeRef = React.useRef<{ element: HTMLElement; hasRing: boolean } | null>(null);
	const remember = React.useCallback(() => {
		const active = document.activeElement;
		beforeRef.current =
			active instanceof HTMLElement && active !== document.body
				? { element: active, hasRing: active.matches(':focus-visible') }
				: null;
	}, []);
	const finalFocus = React.useCallback((): HTMLElement | boolean => {
		const before = beforeRef.current;
		beforeRef.current = null;
		if (before == null || !before.element.isConnected) {
			// Nothing had focus, so nothing gets it back, and no ring stays on the trigger
			blurActive();
			return false;
		}
		before.element.focus({ preventScroll: true, focusVisible: before.hasRing });
		return false;
	}, []);
	const forget = React.useCallback(() => {
		beforeRef.current = null;
	}, []);
	return { remember, forget, finalFocus };
}

function blurActive(): void {
	const active = document.activeElement;
	if (active instanceof HTMLElement) {
		active.blur();
	}
}
