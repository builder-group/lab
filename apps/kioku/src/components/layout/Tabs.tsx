import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn, renderPlainButton } from '../lib';

/**
 * A tab of a row of tabs inside the window, which switches what a pane shows: a database's views, the page panel's
 * Info and Contents, the sidebar's modes, a picker's Emoji and Upload. Every such row draws its tabs with this one part.
 * The current tab, `isCurrent`, takes the selected fill with its label in the label color; the others keep their label
 * in the secondary tone and take a fill under the pointer that is half the current one's, `fill-current-hover`, so a
 * hovered tab never reads as the current one, a tooltip shown or not. A press shows the hover fill, and keyboard focus draws the ring inside the tab's edge, as
 * rows and cells do. Its role is its row's: `tab` in a tab list, or a pressed button where the row isn't one. A choice
 * of value is a `SegmentedControl`, and the window's own tabs are `WINDOW_TAB`.
 */
export const Tab: React.FC<TTabProps> = (props) => {
	const { isCurrent = false, size, className, ...rest } = props;
	return (
		<ButtonPrimitive
			data-slot="tab"
			data-selected={isCurrent ? '' : undefined}
			render={renderPlainButton}
			className={cn(tabVariants({ size }), className)}
			{...rest}
		/>
	);
};

export type TTabProps = ButtonPrimitive.Props &
	VariantProps<typeof tabVariants> & {
		/** The tab whose content shows */
		isCurrent?: boolean;
	};

// The axis, which Settings › Components shows each of
export const TAB_SIZES = ['regular', 'large'] as const;
export type TTabSize = (typeof TAB_SIZES)[number];

/**
 * A tab's look, for a part that brings its own element, such as a view's tab that opens its menu: `data-selected` marks
 * the current one, and an open popup draws as current too
 */
export const tabVariants = cva(
	[
		'inline-flex shrink-0 items-center justify-center gap-1.5 rounded text-sm font-normal whitespace-nowrap transition-colors duration-100 outline-none select-none',
		'focus-visible:outline-ring-inset [&_svg]:pointer-events-none [&_svg]:shrink-0',
		'text-muted not-data-selected:not-data-popup-open:hover:bg-fill-current-hover not-data-selected:not-data-popup-open:active:bg-fill-hover',
		'data-popup-open:bg-fill-selected data-popup-open:text-base-content data-selected:bg-fill-selected data-selected:text-base-content',
		'disabled:text-disabled data-disabled:text-disabled disabled:pointer-events-none'
	],
	{
		variants: {
			size: {
				// Inside content and popovers, beside 24px controls
				regular:
					"h-(--h-control-regular) px-2 [&_svg:not([class*='size-'])]:size-(--icon-sm) [&>svg:first-child]:-ml-0.5",
				// In a top bar, beside its 28px plates
				large:
					"h-(--h-control-large) px-2.5 [&_svg:not([class*='size-'])]:size-(--icon-sm) [&>svg:first-child]:-ml-0.5"
			} satisfies Record<TTabSize, string>
		},
		defaultVariants: { size: 'regular' }
	}
);

/**
 * One of the window's own tabs, in the tab band: a chip, as Safari 27's tab bar draws them without glass. The current
 * tab, `data-selected`, is a raised card on the overlay surface in medium weight; the others sit on the band with their
 * label in the secondary tone and fill with the band's hover gray under the pointer, opaque so it masks what it covers,
 * a clear step under the current card in both themes. `--tab-surface` is its fill, for a part inside that fades into it,
 * and its border color the current card's hairline, which dark shows, for its face to draw with `border-inherit`.
 */
export const WINDOW_TAB = cn(
	'focus-visible:outline-ring-inset rounded-(--radius-card) bg-(--tab-surface) text-sm font-normal outline-none select-none',
	'text-muted not-data-selected:hover:text-base-content [--tab-surface:var(--base-300)] not-data-selected:hover:[--tab-surface:var(--chrome-hover)]',
	'data-selected:text-base-content data-selected:shadow-card border-transparent data-selected:border-(--card-edge) data-selected:font-medium data-selected:[--tab-surface:var(--overlay)]'
);
