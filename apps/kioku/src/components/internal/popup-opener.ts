import React from 'react';

/**
 * What opened a popup, which a press on closes again, as Notion's buttons do and a Mac's: `trigger` for the popup's own
 * `PopoverTrigger` or `MenuTrigger`, the element for a popup another element opens, such as the view toolbar's Filter,
 * a block toolbar's ⋯ or a right-clicked row, and `null` for one nothing on screen opened, such as from a key. It is
 * apart from where the popup is placed, its `anchor`, which can be a point or a box around the blocks a menu acts on.
 */
export type TPopupOpener =
	'trigger' | Element | React.RefObject<Element | null> | (() => Element | null) | null;

/**
 * The props of a popup's root, where one whose state the caller keeps says what opens it: without `opener` a press on
 * its button would leave it open, or close it and open it again
 */
export type TWithOpener<GProps extends { open?: boolean }> = Omit<GProps, 'open'> &
	({ open?: undefined; opener?: undefined } | { open: boolean | undefined; opener: TPopupOpener });

/** An open popup whose opener a press closes */
interface TOpened {
	opener: () => Element | null;
	close: () => void;
}

/**
 * Has a press on a popup's `opener` close it, and shows a button pressed while the popup it opened does. Base UI's own
 * triggers do both already.
 */
export function usePopupOpener(
	opener: TPopupOpener | undefined,
	isOpen: boolean,
	close: () => void
): void {
	const latestRef = React.useRef({ opener, close });
	React.useLayoutEffect(() => {
		latestRef.current = { opener, close };
	});
	React.useLayoutEffect(() => {
		if (!isOpen) {
			return;
		}
		return listen({
			opener: () => openerElement(latestRef.current.opener),
			close: () => latestRef.current.close()
		});
	}, [isOpen]);
	React.useLayoutEffect(() => {
		const element = isOpen ? openerElement(opener) : null;
		if (element?.matches(BUTTON) !== true) {
			return;
		}
		element.setAttribute(PRESSED, '');
		return () => element.removeAttribute(PRESSED);
	}, [isOpen, opener]);
}

function openerElement(opener: TPopupOpener | undefined): Element | null {
	if (opener == null || opener === 'trigger') {
		return null;
	}
	if (opener instanceof Element) {
		return opener;
	}
	return typeof opener === 'function' ? opener() : opener.current;
}

const BUTTON = 'button, [role="button"]';
// As Base UI marks a trigger whose popup is open
const PRESSED = 'data-popup-open';

// MARK: - The press

// The open popups, the one opened last at the end
const opened: TOpened[] = [];

// The opener pressed while its popup was open, until the press ends
let pressed: { element: Element; popup: TOpened } | null = null;

function listen(popup: TOpened): () => void {
	opened.push(popup);
	return () => {
		opened.splice(opened.indexOf(popup), 1);
	};
}

/**
 * A press on the opener of an open popup is nothing but that popup's close, from its start to its click, however long it
 * is held: nothing else hears it, neither the button, which would open the popup again, nor the popup, which would
 * close as from a press elsewhere. A press let go outside the opener does nothing, as a button's.
 */
function onPressStart(event: PointerEvent): void {
	const target = event.target;
	const popup =
		event.button === 0 && target instanceof Node
			? opened.findLast((one) => one.opener()?.contains(target) === true)
			: undefined;
	const element = popup?.opener() ?? null;
	pressed = popup != null && element != null ? { element, popup } : null;
	if (pressed != null) {
		event.stopPropagation();
	}
}

function onMouse(event: Event): void {
	if (pressed != null) {
		// Keeps focus in the popup, which closes as focus leaves it
		event.preventDefault();
		event.stopPropagation();
	}
}

function onPressEnd(event: Event): void {
	const press = pressed;
	pressed = null;
	if (press == null) {
		return;
	}
	event.preventDefault();
	event.stopPropagation();
	if (
		event.target instanceof Node &&
		press.element.contains(event.target) &&
		opened.includes(press.popup)
	) {
		press.popup.close();
	}
}

// On the window, before Base UI's listeners on the document, which close a popup on a press outside it: closed by those,
// it would be gone by the time the press's click reaches the button, which would open it again
if (typeof window !== 'undefined') {
	window.addEventListener('pointerdown', onPressStart, true);
	window.addEventListener('mousedown', onMouse, true);
	window.addEventListener('click', onPressEnd, true);
}
