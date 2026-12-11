import { cn } from '../lib';

// The menu classes, shared by menus, popovers, selects and pickers so every floating surface looks and moves the same

/**
 * The popup surface, macOS's menu with glass off: the overlay's fill, the menu's corner, and its edge and shadow, a
 * 1px outline outside (with a light rim inside in dark) over a soft shadow, all in `shadow-overlay`
 */
export const OVERLAY_SURFACE =
	'density-popup bg-overlay text-base-content rounded-(--radius-overlay) shadow-overlay outline-none';

/**
 * The overlays' one motion, `overlay-motion` in `tokens.css`, a fade: every open and close alike, also one
 * Base UI marks instant, such as a menu opened from the keys or closed with Escape, so a menu never animates one time
 * and not the next
 */
export const OVERLAY_MOTION = 'overlay-motion';

/** A popup at most 60% of the window high, which scrolls inside its list */
export const OVERLAY_FRAME =
	'flex max-h-[min(60dvh,var(--available-height))] flex-col overflow-hidden';

/** The scrolling list inside a menu, bleeding into the popup's padding so its rows keep the menu's inset */
export const OVERLAY_LIST =
	'-m-(--menu-inset) min-h-0 overflow-x-hidden overflow-y-auto p-(--menu-inset)';

/** The leading 14px slot of a row, for a check or a checkbox, so labels line up */
export const OVERLAY_ICON_SLOT =
	'text-faint flex size-icon-sm shrink-0 items-center justify-center';

/**
 * A small heading above a group of rows, AppKit's section header: `--section-label-h`, 11/14 semibold, secondary, at
 * the foot of its line, so it sits closer to its own rows than to the group above
 */
export const OVERLAY_LABEL =
	'text-subtle flex min-h-(--section-label-h) items-end px-2 pb-1 text-xs font-semibold select-none';

/** A menu's last line, `MenuFoot`: a row's height, 11/14 and secondary, its parts apart by a middle dot */
export const OVERLAY_FOOT =
	'text-subtle flex min-h-(--row-h) items-center gap-1.5 px-2 text-xs select-none';

/**
 * A rule between groups, AppKit's separator item: an 11px band with a line in its middle, 16 in from the menu's inner
 * edges as macOS's. Hidden at the start and end of a list and after another rule.
 */
export const OVERLAY_SEPARATOR =
	'bg-separator mx-[calc(var(--menu-separator-inset)-var(--menu-inset))] my-1.25 h-px shrink-0 [[data-menu-list]>&:first-child]:hidden [[data-menu-list]>&:last-child]:hidden [[data-slot=menu-separator]+&]:hidden';

/**
 * The check box, macOS's: 16px, 14 in a menu's row or a Settings row, radius 4, its edge at the strong separator, the
 * accent when checked. Under the pointer it takes the hover fill, as Notion's to-do does, and an accent box a step of
 * the accent; pressed, a step more, darker in light and lighter in dark, as macOS's controls answer a press.
 */
export const CHECKBOX_BOX = cn(
	'ui-scaled border-separator-strong bg-base-100 text-primary-content relative flex size-4 shrink-0 items-center justify-center rounded-(--radius-handle) border transition-colors duration-100',
	'not-data-checked:not-data-indeterminate:hover:bg-surface-hover not-data-checked:not-data-indeterminate:active:bg-surface-pressed',
	'data-checked:bg-primary data-indeterminate:bg-primary data-checked:border-transparent data-indeterminate:border-transparent',
	'data-checked:hover:bg-primary-hover data-indeterminate:hover:bg-primary-hover data-checked:active:bg-primary-pressed data-indeterminate:active:bg-primary-pressed'
);
