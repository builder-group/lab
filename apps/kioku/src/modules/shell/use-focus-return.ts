import React from 'react';

/**
 * Where focus goes when a popover opened from the sidebar closes: back to what had it before, such as the page's
 * text, like Notion's. Without it focus lands on the popover's trigger, which keeps its focus ring after Escape and
 * holds it across pages. `remember` runs as the popover opens, before it takes focus; `finalFocus` is the popup's.
 */
export function useFocusReturn(): {
	remember: () => void;
	finalFocus: () => HTMLElement | boolean;
} {
	const beforeRef = React.useRef<HTMLElement | null>(null);
	const remember = React.useCallback(() => {
		const active = document.activeElement;
		beforeRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
	}, []);
	const finalFocus = React.useCallback((): HTMLElement | boolean => {
		const before = beforeRef.current;
		beforeRef.current = null;
		if (before == null || !before.isConnected) {
			// Nothing had focus, so nothing gets it back, and no ring stays on the trigger
			blurActive();
			return false;
		}
		return before;
	}, []);
	return { remember, finalFocus };
}

function blurActive(): void {
	const active = document.activeElement;
	if (active instanceof HTMLElement) {
		active.blur();
	}
}
