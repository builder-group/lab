import React from 'react';
import { blurActive, focusInPlace } from '../lib';

/**
 * Where focus goes as a popover, menu or dialog closes, the default of `PopoverContent`, `MenuContent` and
 * `DialogContent`: back to what had it before the popup opened, such as the page's text, like Notion's. Base UI's own
 * default focuses the trigger, with a focus ring after any close by key, Escape included, so a trigger that was
 * clicked would light up and hold the ring across pages.
 *
 * - Closing never scrolls anything, also where the caret of the page that gets focus back is far from what shows.
 * - Focus comes back with a ring only when the popup was opened from the keyboard and what had focus showed one. A popup
 *   opened by the pointer gives focus back without a ring, however it closes, so the pointer never leaves a keyboard
 *   ring at rest, even where an Escape closes it before focus went into it and WebKit rings the trigger for the key.
 * - An action that took focus outside the popup, such as Find in page, keeps it.
 * - A popup opened by a press remembers what had focus before the press, which can give focus to the trigger. The
 *   press counts until a key other than a modifier is pressed, however long the popup takes to open on a busy machine.
 *
 * - A context menu closed by a key, Escape or Enter on a row, gives focus to the item it belongs to, `owner`, such as
 *   the right-clicked tab, where the keys go on, as a Mac's list keeps the keys after its context menu. Closed by the
 *   pointer, or with an owner that can't take focus, it gives focus back as the others do.
 *
 * The content components call `remember` as the popup opens, through `RememberFocus`. `forget` leaves focus with
 * nothing on close, such as once ⌘K opened a page. A popup passes its own `finalFocus` to opt out, such as `false`
 * for a table cell that takes focus back itself.
 */
export function useFocusReturn(owner?: () => Element | null): TFocusReturn {
	const beforeRef = React.useRef<TFocusedBefore | null>(null);
	const atOpenRef = React.useRef<Element | null>(null);
	const remember = React.useCallback(
		(
			focused: TFocusedBefore | null = focusedBeforeOpen(),
			atOpen: Element | null = document.activeElement
		) => {
			beforeRef.current = focused;
			atOpenRef.current = atOpen;
		},
		[]
	);
	const forget = React.useCallback(() => {
		beforeRef.current = null;
		atOpenRef.current = null;
	}, []);
	const finalFocus = React.useCallback(
		(closeType?: string): boolean => {
			const before = beforeRef.current;
			const atOpen = atOpenRef.current;
			beforeRef.current = null;
			atOpenRef.current = null;
			const active = document.activeElement;
			// Focus still where it was as the popup opened, such as on a trigger the opening click focused when a key
			// closed the popup before focus went into it, wasn't taken by an action
			const isWhereItWas = active != null && (active === atOpen || active === before?.element);
			const isTaken =
				active instanceof HTMLElement &&
				active !== document.body &&
				active.closest(POPUPS) == null &&
				!isWhereItWas;
			if (isTaken) {
				return false;
			}
			const item = closeType === 'keyboard' ? owner?.() : null;
			if (item instanceof HTMLElement && item.isConnected) {
				focusWithRing(item, before?.hasRing === true);
				if (document.activeElement === item) {
					return false;
				}
			}
			if (before?.element.isConnected === true) {
				focusWithRing(before.element, before.hasRing);
			} else if (before?.outside?.isConnected === true) {
				focusWithRing(before.outside, false);
			} else {
				// Nothing had focus, so nothing gets it back, and no ring stays on the trigger
				blurActive();
			}
			return false;
		},
		[owner]
	);
	return { remember, forget, finalFocus };
}

export interface TFocusReturn {
	/**
	 * Remembers what had focus before the popup opened, or `focused`, and what has it as the popup opens, `atOpen`,
	 * such as the trigger a click focused
	 */
	remember: (focused?: TFocusedBefore | null, atOpen?: Element | null) => void;
	forget: () => void;
	/**
	 * For the popup's `finalFocus`, which Base UI calls with how the popup closed, `keyboard` or the pointer's kind; it
	 * moves focus itself and tells Base UI to leave it alone
	 */
	finalFocus: (closeType?: string) => boolean;
}

/**
 * Rendered inside a popup, so it mounts as the popup opens: reads what had focus before it and what has it now as it
 * first renders, before the popup or a field in it takes focus, and hands them to `onOpen`
 */
export const RememberFocus: React.FC<{
	onOpen: (focused: TFocusedBefore | null, atOpen: Element | null) => void;
}> = (props) => {
	const { onOpen } = props;
	const [focused] = React.useState(() => ({
		before: focusedBeforeOpen(),
		atOpen: document.activeElement
	}));
	React.useLayoutEffect(() => onOpen(focused.before, focused.atOpen), [onOpen, focused]);
	return null;
};

// The content components' surfaces, which focus left inside of is the popup's
const POPUPS =
	'[data-slot="popover"], [data-slot="menu"], [data-slot="dialog"], [data-slot="select-popup"]';

/**
 * Whether a popup is open that a press outside closes, so that press does nothing else. An editor over the text it
 * edits, `isInPlace`, isn't one: a press outside goes on where it lands, as out of any text being typed.
 */
export function isPopupOpen(): boolean {
	return document.querySelector(`:is(${POPUPS})[data-open]:not([data-in-place])`) != null;
}

/** What had focus before a popup opened, and whether it showed a focus ring */
export interface TFocusedBefore {
	element: HTMLElement;
	hasRing: boolean;
	/** What had focus behind the popup `element` is in, which gets it once that popup is gone, such as a menu's */
	outside: HTMLElement | null;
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
		hasRing: press != null ? press.hasRing : active.matches(':focus-visible'),
		outside: active.closest(POPUPS) != null ? lastOutside : null
	};
}

/*
 * What had focus when the pointer was last pressed, before the press could give it to a trigger, until a key other
 * than a modifier is pressed, so a ⌘-click counts as a press. It isn't timed: a popup can open long after its press
 * while the window is busy, and a timed press then gave focus back to the trigger rather than to what had it. A press
 * leaves no ring to give back.
 */
let lastPress: { focused: Element | null; hasRing: false } | null = null;

// What had focus at the last press or key outside any popup, see `TFocusedBefore.outside`
let lastOutside: HTMLElement | null = null;

function noteOutside(): void {
	const active = document.activeElement;
	if (active?.closest(POPUPS) == null) {
		lastOutside = active instanceof HTMLElement && active !== document.body ? active : null;
	}
}

if (typeof document !== 'undefined') {
	document.addEventListener(
		'pointerdown',
		(event) => {
			lastPress = { focused: document.activeElement, hasRing: false };
			noteOutside();
			dropRing(event.target);
		},
		true
	);
	document.addEventListener(
		'keydown',
		(event) => {
			noteOutside();
			if (!MODIFIERS.has(event.key)) {
				lastPress = null;
			}
		},
		true
	);
}

const MODIFIERS = new Set(['Meta', 'Shift', 'Control', 'Alt', 'CapsLock', 'Fn']);

/**
 * A press on what has focus with a ring, such as a ⌘-click on a sidebar row reached by the keys, takes its ring away,
 * since focus stays where it is and the browser keeps the ring an element was focused with: the pointer never leaves a
 * keyboard ring at rest. A field being edited keeps its ring, as every AppKit text field does.
 */
function dropRing(target: EventTarget | null): void {
	const active = document.activeElement;
	if (
		!(active instanceof HTMLElement) ||
		!(target instanceof Node) ||
		!active.contains(target) ||
		!active.matches(':focus-visible') ||
		isTextEntry(active) ||
		// Focus moved out of a popup for a moment would close it
		active.closest(FLOATING) != null ||
		isItemWithin(active, target)
	) {
		return;
	}
	focusWithRing(active, false);
}

/**
 * Focuses `element` with a ring or without one. WebKit's heuristic gives the focused element a ring on any key, so an
 * element that already has focus, such as a trigger a key reached before its popup took focus, is blurred first: a
 * second `focus` on it would keep the ring it has.
 */
function focusWithRing(element: HTMLElement, hasRing: boolean): void {
	if (document.activeElement === element && element.matches(':focus-visible') !== hasRing) {
		element.blur();
	}
	focusInPlace(element, { focusVisible: hasRing });
}

const FLOATING = `${POPUPS}, [role="dialog"], [role="menu"], [role="listbox"]`;

// The items of a widget that keeps focus itself while the pointer picks among them
const ITEMS = 'td, th, tr, [role="gridcell"], [role="row"], [role="option"]';

/**
 * Whether `target` is an item inside `active`, such as a cell of a table's grid, which keeps focus while a Shift+click
 * extends its selection: moving its focus away for a moment would end that selection
 */
function isItemWithin(active: HTMLElement, target: Node): boolean {
	const element = target instanceof Element ? target : target.parentElement;
	const item = element?.closest(ITEMS);
	return item != null && item !== active && active.contains(item);
}

function isTextEntry(element: HTMLElement): boolean {
	return element.isContentEditable || element.matches('input, textarea, select');
}

/**
 * Where a popover puts focus as it opens, the default of `PopoverContent`: its first field, else its first control,
 * and never a close button, `data-close`, such as a header's ×, which would open with its ring and its tooltip
 * showing. A popup with neither takes focus itself, so Escape and the arrow keys still reach it.
 */
export function initialFocusIn(popup: HTMLElement | null): HTMLElement | true {
	if (popup == null) {
		return true;
	}
	return (
		popup.querySelector<HTMLElement>(FIRST_FIELD) ??
		popup.querySelector<HTMLElement>(FIRST_CONTROL) ??
		popup
	);
}

/**
 * Where a dialog puts focus as it opens, the default of `DialogContent`: its first field, else a control that took
 * focus as it mounted, such as a confirm's default button, else the dialog itself. A macOS sheet draws no ring until Tab
 * moves into it, so a dialog opened from the keys, such as from ⌘K, opens with no button or switch ringed, and Escape
 * and Tab still reach it.
 */
export function dialogFocusIn(popup: HTMLElement | null): HTMLElement | true {
	if (popup == null) {
		return true;
	}
	const active = document.activeElement;
	const isMounted = active instanceof HTMLElement && active !== popup && popup.contains(active);
	return popup.querySelector<HTMLElement>(FIRST_FIELD) ?? (isMounted ? active : popup);
}

const FIRST_FIELD =
	'input:not([type="hidden"]):not([disabled]):not([aria-hidden="true"]), textarea:not([disabled]), [role="combobox"]';
const FIRST_CONTROL =
	'button:not([disabled]):not([data-close]):not([tabindex="-1"]), [href]:not([data-close]), [tabindex="0"]:not([data-close])';
