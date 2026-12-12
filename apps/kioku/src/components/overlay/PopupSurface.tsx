import React from 'react';
import { createPortal } from 'react-dom';
import { OVERLAY_SURFACE, PopupPlace, useComposedRef } from '../internal';
import { cn, useWholeRowLists, wholeRowsHeight } from '../lib';
import { usePortalContainer } from './portal-container';

/**
 * The surface every popup draws on, for popups the library's Base UI parts don't place: the overlay fill, a hairline
 * and the overlay shadow. `placement="fixed"` mounts it in the window's portal and fixes it where `style` says, for a
 * popup placed by hand at the caret's line, such as the `/` menu, scaling in from `origin`. `inline` draws it where it
 * sits, such as a submenu beside its menu or a pinned specimen. `isKeepingFocus` keeps a press inside from taking
 * focus, so the editor keeps its caret and selection. Placed by hand, it moves by the overlays' one rule, as Base UI's
 * popups do: it comes in with `animate-popover-in`, and as it unmounts a copy of it, inert and hidden from assistive
 * tech, fades out where it was, since what unmounts it can't wait. A surface that scrolls within a `maxHeight` in
 * pixels, such as the `@` menu, ends on its last whole row, and so does a list that scrolls inside it, such as the `/`
 * menu's, as every scrolling list in a popup does, see `useWholeRowLists`.
 */
export const PopupSurface: React.FC<TPopupSurfaceProps> = (props) => {
	const {
		placement = 'inline',
		layer = 'popup',
		origin = 'top',
		isKeepingFocus = false,
		className,
		style,
		ref,
		onPointerDown,
		children,
		...rest
	} = props;
	const container = usePortalContainer();
	const surfaceRef = React.useRef<HTMLDivElement | null>(null);
	// A list inside, such as the `/` menu's above its foot, ends on a whole row as every popup's list does
	const setRef = useComposedRef(surfaceRef, ref, useWholeRowLists());
	const room = typeof style?.maxHeight === 'number' ? style.maxHeight : null;
	const [wholeRows, setWholeRows] = React.useState<number | null>(null);
	// Measured again as what it lists changes, such as with each letter typed into the `@` menu
	React.useLayoutEffect(() => {
		const element = surfaceRef.current;
		const next = element != null && room != null ? wholeRowsHeight(element, room) : null;
		setWholeRows((current) => (current === next ? current : next));
	}, [room, children]);
	// Fades out where it was once it unmounts, as Base UI's popups do, see `leaveWithFade`
	React.useLayoutEffect(() => {
		const element = surfaceRef.current;
		if (placement !== 'fixed' || element == null) {
			return;
		}
		const parent = element.parentNode;
		// A popup that comes takes the place of one still fading, as a menu opened again or one that mounts anew as its
		// list changes, such as the `/` menu's as letters are typed, so no copy shows under it
		for (const leaving of parent?.querySelectorAll(':scope > [data-slot="popup-leaving"]') ?? []) {
			leaving.remove();
		}
		return () => leaveWithFade(element, parent);
	}, [placement]);
	const surface = (
		<div
			ref={setRef}
			data-slot="popup-surface"
			onPointerDown={(event) => {
				if (isKeepingFocus) {
					event.preventDefault();
				}
				onPointerDown?.(event);
			}}
			className={cn(
				OVERLAY_SURFACE,
				placement === 'fixed' && [
					'animate-popover-in fixed',
					layer === 'popup' ? 'z-(--z-popup)' : 'z-(--z-overlay-content)',
					origin === 'top' ? 'origin-top-left' : 'origin-bottom-left'
				],
				className
			)}
			style={room != null && wholeRows != null ? { ...style, maxHeight: wholeRows } : style}
			{...rest}
		>
			<PopupPlace>{children}</PopupPlace>
		</div>
	);
	return placement === 'fixed' ? createPortal(surface, container ?? document.body) : surface;
};

export interface TPopupSurfaceProps extends React.ComponentProps<'div'> {
	placement?: 'fixed' | 'inline';
	/**
	 * Over Base UI's popups, for the editor's menus at the caret (`popup`), or beside them, for toolbars and cards that a
	 * menu may open over (`overlay`)
	 */
	layer?: 'popup' | 'overlay';
	/** The edge it scales in from: `top` when it opens below its anchor, `bottom` above it */
	origin?: 'top' | 'bottom';
	isKeepingFocus?: boolean;
}

/**
 * Leaves a copy of a popup placed by hand where it was, inert, hidden from assistive tech and out of the pointer's way,
 * which fades out by the overlays' rule, `animate-popover-out`, and is gone once it has
 */
function leaveWithFade(element: HTMLElement, parent: ParentNode | null): void {
	const into = element.parentNode ?? parent;
	if (into == null) {
		return;
	}
	const copy = element.cloneNode(true) as HTMLElement;
	for (const named of [copy, ...copy.querySelectorAll('[id]')]) {
		named.removeAttribute('id');
	}
	// What finds the popup, such as `data-slash-menu`, finds the one that shows, never its copy
	for (const name of copy.getAttributeNames()) {
		if (name.startsWith('data-')) {
			copy.removeAttribute(name);
		}
	}
	copy.dataset['slot'] = 'popup-leaving';
	copy.setAttribute('aria-hidden', 'true');
	copy.inert = true;
	copy.style.pointerEvents = 'none';
	copy.style.animation = 'var(--animate-popover-out)';
	const remove = (): void => copy.remove();
	copy.addEventListener('animationend', remove, { once: true });
	// Gone also where the animation doesn't end, such as in a hidden window
	window.setTimeout(remove, LEAVING_MS);
	into.appendChild(copy);
}

// Longer than `--duration-overlay-out`, after which a copy goes whether its fade ended or not
const LEAVING_MS = 300;
