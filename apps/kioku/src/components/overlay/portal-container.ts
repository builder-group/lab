import React from 'react';

/**
 * Where popups mount: the window's body, or a box that shows its inside in another theme, such as a theme preview on
 * Settings › Components, so a menu opened there takes the box's colors. Every portal of the library reads it.
 */
export const PortalContainerContext = React.createContext<HTMLElement | null>(null);

/** The element popups mount in, `undefined` for the body */
export function usePortalContainer(): HTMLElement | undefined {
	return React.use(PortalContainerContext) ?? undefined;
}
