import React from 'react';
import { createPortal } from 'react-dom';
import { cn, useComposedRef, useWholeRowLists, wholeRowsHeight } from '../lib';
import { OVERLAY_SURFACE } from './classes';
import { usePortalContainer } from './portal-container';

/**
 * The surface every popup draws on, for popups the library's Base UI parts don't place: the overlay fill, a hairline
 * and the overlay shadow. `placement="fixed"` mounts it in the window's portal and fixes it where `style` says, for a
 * popup placed by hand at the caret's line, such as the `/` menu, scaling in from `origin`. `inline` draws it where it
 * sits, such as a submenu beside its menu or a pinned specimen. `isKeepingFocus` keeps a press inside from taking
 * focus, so the editor keeps its caret and selection. A surface that scrolls within a `maxHeight` in pixels, such as
 * the `@` menu, ends on its last whole row, and so does a list that scrolls inside it, such as the `/` menu's, as every
 * scrolling list in a popup does, see `useWholeRowLists`.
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
			{children}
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
