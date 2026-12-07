import React from 'react';
import { blurActive } from '../lib';

/**
 * Where focus goes as a popover, menu or dialog closes, the default of `PopoverContent`, `MenuContent` and
 * `DialogContent`: back to what had it before the popup opened, such as the page's text, like Notion's. Base UI's own
 * default focuses the trigger, with a focus ring after any close by key, Escape included, so a trigger that was
 * clicked would light up and hold the ring across pages.
 *
 * - Focus comes back with a ring only when it had one, so the popup was reached by keyboard.
 * - An action that took focus outside the popup, such as Find in page, keeps it.
 * - A popup opened by a press remembers what had focus before the press, which can give focus to the trigger. The
 *   press counts until a key is pressed, however long the popup takes to open on a busy machine.
 *
 * The content components call `remember` as the popup opens, through `RememberFocus`. `forget` leaves focus with
 * nothing on close, such as once ⌘K opened a page. A popup passes its own `finalFocus` to opt out, such as `false`
 * for a table cell that takes focus back itself.
 */
export function useFocusReturn(): TFocusReturn {
	const beforeRef = React.useRef<TFocusedBefore | null>(null);
	const remember = React.useCallback((focused: TFocusedBefore | null = focusedBeforeOpen()) => {
		beforeRef.current = focused;
	}, []);
	const forget = React.useCallback(() => {
		beforeRef.current = null;
	}, []);
	const finalFocus = React.useCallback((): boolean => {
		const before = beforeRef.current;
		beforeRef.current = null;
		const active = document.activeElement;
		const isTaken =
			active instanceof HTMLElement && active !== document.body && active.closest(POPUPS) == null;
		if (isTaken) {
			return false;
		}
		if (before == null || !before.element.isConnected) {
			// Nothing had focus, so nothing gets it back, and no ring stays on the trigger
			blurActive();
			return false;
		}
		before.element.focus({ preventScroll: true, focusVisible: before.hasRing });
		return false;
	}, []);
	return { remember, forget, finalFocus };
}

export interface TFocusReturn {
	/** Remembers what has focus now, or `focused`, read as the popup began to open */
	remember: (focused?: TFocusedBefore | null) => void;
	forget: () => void;
	/** For the popup's `finalFocus`; it moves focus itself and tells Base UI to leave it alone */
	finalFocus: () => boolean;
}

/**
 * Rendered inside a popup, so it mounts as the popup opens: reads what has focus as it first renders, before the
 * popup or a field in it takes focus, and hands it to `onOpen`
 */
export const RememberFocus: React.FC<{ onOpen: (focused: TFocusedBefore | null) => void }> = (
	props
) => {
	const { onOpen } = props;
	const [focused] = React.useState(focusedBeforeOpen);
	React.useLayoutEffect(() => onOpen(focused), [onOpen, focused]);
	return null;
};

// The content components' surfaces, which focus left inside of is the popup's
const POPUPS = '[data-slot="popover"], [data-slot="menu"], [data-slot="dialog"]';

/** What had focus before a popup opened, and whether it showed a focus ring */
export interface TFocusedBefore {
	element: HTMLElement;
	hasRing: boolean;
}

function focusedBeforeOpen(): TFocusedBefore | null {
	const press = lastPress;
	// A popup the last press opened, rather than a key since
	const active = press != null ? press.focused : document.activeElement;
	if (!(active instanceof HTMLElement) || active === document.body) {
		return null;
	}
	return {
		element: active,
		hasRing: press != null ? press.hasRing : active.matches(':focus-visible')
	};
}

/*
 * What had focus when the pointer was last pressed, before the press could give it to a trigger, until a key is
 * pressed. It isn't timed: a popup can open long after its press while the window is busy, and a timed press then
 * gave focus back to the trigger rather than to what had it.
 */
let lastPress: { focused: Element | null; hasRing: boolean } | null = null;

if (typeof document !== 'undefined') {
	document.addEventListener(
		'pointerdown',
		() => {
			const focused = document.activeElement;
			lastPress = {
				focused,
				hasRing: focused instanceof HTMLElement && focused.matches(':focus-visible')
			};
		},
		true
	);
	document.addEventListener(
		'keydown',
		() => {
			lastPress = null;
		},
		true
	);
}
