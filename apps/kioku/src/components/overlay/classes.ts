// The menu classes, shared by menus, popovers, selects and pickers so every floating surface looks and moves the same

/** The popup surface: popover fill, a hairline and a light overlay shadow */
export const OVERLAY_SURFACE =
	'bg-overlay text-base-content rounded-(--radius-overlay) border-[0.5px] border-base-content/11 shadow-overlay outline-none';

/** Scales in from the anchor and fades in 150ms, out in 120ms */
export const OVERLAY_MOTION =
	'origin-(--transform-origin) transition-[opacity,scale] duration-fast ease-out-quint data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-ending-style:duration-[120ms] data-instant:transition-none';

/** A popup at most 60% of the window high, which scrolls inside its list */
export const OVERLAY_FRAME =
	'flex max-h-[min(60dvh,var(--available-height))] flex-col overflow-hidden';

/** The scrolling list inside a menu, bleeding into the popup's padding so rows keep their 4px inset */
export const OVERLAY_LIST = '-m-1 min-h-0 overflow-x-hidden overflow-y-auto p-1';

/**
 * A 28px row, highlighted by pointer or keyboard, 1px from the next (`list-row`), the 1px above it its own to hit
 * (`before:`), so the pointer is always on a row, never between two; `list-row` adds the keyboard ring to a
 * highlight the arrows moved. Its own icons are 14px, whatever size they bring from elsewhere, such as a property
 * type's icon, and a page's icon inside it stays 16px. A leading icon is muted; a danger row is red, its icon too, and
 * highlights red. Hover and focus highlight it too, for rows that are plain buttons.
 */
export const OVERLAY_ROW =
	"list-row before:absolute before:inset-x-0 before:-top-px before:h-px before:content-[''] text-base-content relative flex h-(--h-menu-row) w-full min-w-0 items-center gap-2 rounded px-2 text-left text-sm font-normal outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&>svg]:size-(--icon-sm) [&_svg:not([class*='size-'])]:size-(--icon-row) [&>svg:not([class*='text-'])]:text-faint data-highlighted:bg-(color:--menu-row-highlight) data-popup-open:bg-(color:--menu-row-highlight) data-[intent=error]:text-error-ink data-[intent=error]:[--menu-row-highlight:color-mix(in_oklab,var(--error)_20%,transparent)] data-[intent=error]:[&_svg]:text-error-ink!";

/** Highlights for rows that are plain buttons rather than Base UI items */
export const OVERLAY_BUTTON_ROW =
	'hover:bg-(color:--menu-row-highlight) focus-visible:bg-(color:--menu-row-highlight)';

/** The leading 14px slot of a row, for a check or a checkbox, so labels line up */
export const OVERLAY_ICON_SLOT =
	'text-faint flex size-(--icon-sm) shrink-0 items-center justify-center';

/** The end of a row: a shortcut, a value such as "Default", or a submenu's chevron */
export const OVERLAY_TRAILING =
	'text-muted ml-auto flex shrink-0 items-center gap-1.5 text-sm font-normal';

/** A small heading above a group of rows */
export const OVERLAY_LABEL =
	'text-subtle mt-1 flex min-h-(--h-row-sm) items-center px-2 text-xs font-medium first:mt-0';

/** A menu's last line, `MenuFoot`: small and muted, its parts apart by a middle dot */
export const OVERLAY_FOOT =
	'text-subtle flex min-h-(--h-row-sm) items-center gap-1.5 px-2 text-xs select-none';

/** A rule between groups, hidden at the start and end of a list and after another rule */
export const OVERLAY_SEPARATOR =
	'bg-base-content/8 -mx-1 my-1 h-px shrink-0 [[data-menu-list]>&:first-child]:hidden [[data-menu-list]>&:last-child]:hidden [[data-slot=menu-separator]+&]:hidden';

/** The search strip at the top of a searchable list, such as a picker's, with chips before the field where it has them */
export const OVERLAY_SEARCH_BAR =
	'border-base-content/8 flex min-h-9 shrink-0 flex-wrap items-center gap-1 border-b-[0.5px] px-2 py-1.5';

/** The field in `OVERLAY_SEARCH_BAR` */
export const OVERLAY_SEARCH_INPUT =
	'text-base-content placeholder:text-faint h-(--h-control-xs) min-w-16 flex-1 bg-transparent text-sm outline-none';

/** The 16px checkbox, also drawn inside menu rows */
export const CHECKBOX_BOX =
	'border-base-content/72 bg-base-100 text-primary-content data-checked:bg-primary data-indeterminate:bg-primary relative flex size-4 shrink-0 items-center justify-center rounded-(--radius-inline) border transition-colors duration-100 data-checked:border-transparent data-indeterminate:border-transparent';
