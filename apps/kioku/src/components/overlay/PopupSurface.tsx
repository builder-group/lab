import React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib';
import { OVERLAY_SURFACE } from './classes';
import { usePortalContainer } from './portal-container';

/**
 * The surface every popup draws on, for popups the library's Base UI parts don't place: the overlay fill, a hairline
 * and the overlay shadow. `placement="fixed"` mounts it in the window's portal and fixes it where `style` says, for a
 * popup placed by hand at the caret's line, such as the `/` menu, scaling in from `origin`. `inline` draws it where it
 * sits, such as a submenu beside its menu or a pinned specimen. `isKeepingFocus` keeps a press inside from taking
 * focus, so the editor keeps its caret and selection.
 */
export const PopupSurface: React.FC<TPopupSurfaceProps> = (props) => {
	const {
		placement = 'inline',
		layer = 'popup',
		origin = 'top',
		isKeepingFocus = false,
		className,
		onPointerDown,
		...rest
	} = props;
	const container = usePortalContainer();
	const surface = (
		<div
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
			{...rest}
		/>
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
