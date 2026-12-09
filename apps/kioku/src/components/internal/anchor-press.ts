import type { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import React from 'react';

/**
 * A popup's anchor, as Base UI's positioner takes it: an element, a ref to one, a function returning one, or a
 * virtual element such as a selection's box
 */
export type TPopupAnchor = PopoverPrimitive.Positioner.Props['anchor'];

/** What closes the popup of a `Popover` or a `Menu` from inside it, its root's `actions.close` */
export const PopupCloseContext = React.createContext<React.RefObject<{
	close: () => void;
} | null> | null>(null);

/** The root's actions, the caller's own or new ones, and the context that gives their close to the popup's parts */
export function usePopupActions<GActions extends { close: () => void }>(
	actionsRef: React.RefObject<GActions | null> | undefined
): React.RefObject<GActions | null> {
	const ownRef = React.useRef<GActions | null>(null);
	return actionsRef ?? ownRef;
}

/**
 * The element a popup is anchored to is its trigger, as Notion's are: a press on it while the popup is open closes the
 * popup and opens nothing. Base UI's own triggers do so already; a popup opened by a button of its own, from its
 * `onClick` or `onPointerDown`, and placed against it with `anchor`, such as the view toolbar's Filter, would stay open
 * or open again from the button's handler. So the press and its click on the anchor of an open popup stop at the
 * document, before the button's handlers, and the click closes the popup. `popup` is the popup, whose `data-open` says
 * it is open rather than closing.
 */
export function useAnchorPressCloses(
	anchor: TPopupAnchor,
	popup: React.RefObject<HTMLElement | null>
): void {
	// The anchor as the latest render gave it, which the listeners read at the press
	const anchorRef = React.useRef(anchor);
	React.useLayoutEffect(() => {
		anchorRef.current = anchor;
	}, [anchor]);
	const close = React.use(PopupCloseContext);
	React.useEffect(() => {
		// The press that began on the anchor of the open popup, whose click goes with it once the popup has closed
		let pressed: Element | null = null;
		const onAnchor = (event: Event): Element | null => {
			const element = anchorElement(anchorRef.current);
			const target = event.target;
			// Base UI's trigger toggles its popup itself, and a submenu's anchor is a row of the popup it opens from
			return element != null &&
				target instanceof Node &&
				element.contains(target) &&
				element.closest(BASE_UI_TRIGGER) == null &&
				element.closest(POPUP) == null
				? element
				: null;
		};
		const onPress = (event: PointerEvent): void => {
			// A closed popup, as most are, has nothing to look up
			pressed = popup.current?.hasAttribute('data-open') === true ? onAnchor(event) : null;
			if (pressed != null) {
				event.stopPropagation();
			}
		};
		// Only the click of a press that began while the popup was open, never the one that opened it, as a chip opening
		// its picker on the press down does
		const onClick = (event: MouseEvent): void => {
			if (pressed != null && onAnchor(event) === pressed) {
				event.stopPropagation();
				close?.current?.close();
			}
			pressed = null;
		};
		document.addEventListener('pointerdown', onPress, true);
		document.addEventListener('click', onClick, true);
		return () => {
			document.removeEventListener('pointerdown', onPress, true);
			document.removeEventListener('click', onClick, true);
		};
	}, [popup, close]);
}

function anchorElement(anchor: TPopupAnchor): Element | null {
	const value = typeof anchor === 'function' ? anchor() : anchor;
	const element = value != null && 'current' in value ? value.current : value;
	return element instanceof Element ? element : null;
}

// The library's wrappers of Base UI's triggers mark them
const BASE_UI_TRIGGER = '[data-slot="popover-trigger"], [data-slot="menu-trigger"]';
const POPUP = '[data-slot="popover"], [data-slot="menu"]';
