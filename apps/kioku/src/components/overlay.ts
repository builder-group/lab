// Shared by menus, popovers, selects and pickers, so every floating surface looks and moves the same

/** The popup surface: popover fill, a hairline and Capy's light overlay shadow */
export const OVERLAY_SURFACE =
	'bg-popover text-foreground rounded-lg border-[0.5px] border-border-2 shadow-overlay outline-none';

/** Scales in from the anchor and fades, and the reverse on close */
export const OVERLAY_MOTION =
	'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out-quint data-starting-style:scale-97 data-starting-style:opacity-0 data-ending-style:scale-97 data-ending-style:opacity-0';

/** A 28px row in a menu or list, highlighted by pointer or keyboard */
export const OVERLAY_ROW =
	"text-foreground data-highlighted:bg-popover-hover relative flex h-7 w-full cursor-default items-center gap-2 rounded-md px-2 text-left text-sm outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5 [&_svg:not([class*='text-'])]:text-icon-muted";

/** A small heading above a group of rows */
export const OVERLAY_LABEL = 'text-muted-foreground-2 flex h-[22px] items-center px-2 text-xs font-medium';

export const OVERLAY_SEPARATOR = 'bg-border-1 -mx-1 my-1 h-px';
