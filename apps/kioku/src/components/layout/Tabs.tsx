import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva } from 'class-variance-authority';
import React from 'react';
import { renderPlainButton, TRACK, TRACK_ITEM, type TWithIsDisabled } from '../internal';
import { cn } from '../lib';

/**
 * A row of tabs on the track, which holds `Tab`s: its role is the row's, such as `tablist`, which its caller gives with
 * the keys that go with it
 */
export const TabTrack: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div data-slot="tab-track" className={cn(TRACK, className)} {...rest} />;
};

/**
 * A tab of a row of tabs inside the window, which switches what a pane shows: the page panel's Info and Contents, the
 * sidebar's modes, a page's Page and Markdown, a picker's Emoji and Upload. Every such row is a `TabTrack` of these, the
 * current one, `isCurrent`, raised. A database's views are the one row without a track, `variant="text"`: page content
 * rather than chrome, many and scrolling, they keep Notion's text tabs, the current one on the selected fill. Keyboard
 * focus draws the ring inside the tab's edge, as rows and cells do. Its role is its row's: `tab` in a tab list, or a
 * pressed button where the row isn't one. A choice of value is a `SegmentedControl`.
 */
export const Tab: React.FC<TTabProps> = (props) => {
	const { isCurrent = false, isDisabled, variant = 'default', size, className, ...rest } = props;
	return (
		<ButtonPrimitive
			data-slot="tab"
			data-current={isCurrent ? '' : undefined}
			render={renderPlainButton}
			className={cn(
				variant === 'text' ? tabVariants() : TRACK_ITEM,
				size != null && TAB_SIZE[size],
				className
			)}
			{...rest}
		/>
	);
};

export type TTabProps = TWithIsDisabled<ButtonPrimitive.Props> & {
	/** The tab whose content shows */
	isCurrent?: boolean;
	variant?: TTabVariant;
	/** Another size than the place's, for a different role */
	size?: TTabSize;
};

// The axes, which Settings › Components shows each of
export const TAB_VARIANTS = ['default', 'text'] as const;
export const TAB_SIZES = ['regular', 'large'] as const;
export type TTabVariant = (typeof TAB_VARIANTS)[number];
export type TTabSize = (typeof TAB_SIZES)[number];

const TAB_SIZE = { regular: 'control-regular', large: 'control-large' } as const satisfies Record<
	TTabSize,
	string
>;

/**
 * A database's view tab, Notion's text tab, for a part that brings its own element, such as a view's tab that opens its
 * menu: `data-current` marks the current one on the selected fill, and an open popup draws as current too
 */
export const tabVariants = cva([
	'inline-flex shrink-0 items-center justify-center gap-1.5 rounded text-sm font-normal whitespace-nowrap transition-colors duration-100 outline-none select-none',
	"h-(--control-h) px-[calc(var(--control-px)-4px)] [&_svg:not([class*='size-'])]:size-(--icon-sm) [&>svg:first-child]:-ml-0.5",
	'focus-visible:outline-ring-inset [&_svg]:pointer-events-none [&_svg]:shrink-0',
	'text-muted not-data-current:not-data-popup-open:hover:bg-fill-current-hover not-data-current:not-data-popup-open:active:bg-fill-hover',
	'data-popup-open:bg-fill-selected data-popup-open:text-base-content data-current:bg-fill-selected data-current:text-base-content',
	'disabled:text-disabled data-disabled:text-disabled disabled:pointer-events-none'
]);

/**
 * One of the window's own tabs, in the tab band: an option of the band's track, as Safari 27's tab bar draws them
 * without glass, the current one raised in medium weight, the others in the secondary tone
 */
export const WINDOW_TAB = cn(TRACK_ITEM, 'data-current:font-medium');
