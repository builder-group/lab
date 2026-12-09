import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva } from 'class-variance-authority';
import React from 'react';
import { cn, renderPlainButton } from '../lib';

/*
 * The one look for choosing among a few, macOS 27's segmented control and Safari's tab bar without glass: a track on the
 * control fill, at its place's control height, a capsule in a bar, and its options as plates inside it, each
 * `--group-inset` in from the track's edge with its corner less the inset. The current one is raised, on its own fill
 * with a plate's shadow and its label in the label color; the others keep their label in the secondary tone and take a
 * fill under the pointer that is half the current one's, `fill-current-hover`, on the same plate, so a hovered option
 * never reads as the current one. No accent: blue stays for on, checked, focused and selected. Plates are pseudo
 * elements, so hover and the current option never move anything. `SegmentedControl` picks a value with it, `Tab` and
 * `TabTrack` switch what a pane shows, and `WINDOW_TAB` is the window's own tabs on it.
 */
export const TRACK =
	'bg-fill-control inline-flex h-(--control-h) shrink-0 items-stretch rounded-(--control-radius)';

export const TRACK_ITEM = cn(
	'relative isolate inline-flex shrink-0 items-center justify-center gap-1.5 rounded-(--control-radius) px-[calc(var(--control-px)-2px)] text-sm font-normal whitespace-nowrap transition-colors duration-100 outline-none select-none',
	"before:absolute before:inset-(--group-inset) before:-z-1 before:rounded-[calc(var(--control-radius)-var(--group-inset))] before:transition-colors before:duration-100 before:content-['']",
	'text-muted not-data-selected:hover:text-base-content not-data-selected:hover:before:bg-fill-current-hover not-data-selected:active:before:bg-fill-hover',
	'data-selected:text-base-content data-selected:before:bg-fill-raised data-selected:before:shadow-plate',
	// A glyph beside the label at its place's control icon, as a button's, unless it sets its own; a page's icon in a
	// window tab keeps its own box
	"[&>svg]:[--icon-stroke:var(--control-icon-stroke)] [&>svg:not([class*='size-'])]:size-(--control-icon)",
	'focus-visible:outline-ring-inset [&_svg]:pointer-events-none [&_svg]:shrink-0',
	'disabled:text-disabled data-disabled:text-disabled disabled:pointer-events-none'
);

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
	const { isCurrent = false, variant = 'track', size, className, ...rest } = props;
	return (
		<ButtonPrimitive
			data-slot="tab"
			data-selected={isCurrent ? '' : undefined}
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

export type TTabProps = ButtonPrimitive.Props & {
	/** The tab whose content shows */
	isCurrent?: boolean;
	variant?: TTabVariant;
	/** Another size than the place's, for a different role */
	size?: TTabSize;
};

// The axes, which Settings › Components shows each of
export const TAB_VARIANTS = ['track', 'text'] as const;
export const TAB_SIZES = ['regular', 'large'] as const;
export type TTabVariant = (typeof TAB_VARIANTS)[number];
export type TTabSize = (typeof TAB_SIZES)[number];

const TAB_SIZE = { regular: 'control-regular', large: 'control-large' } as const satisfies Record<
	TTabSize,
	string
>;

/**
 * A database's view tab, Notion's text tab, for a part that brings its own element, such as a view's tab that opens its
 * menu: `data-selected` marks the current one on the selected fill, and an open popup draws as current too
 */
export const tabVariants = cva([
	'inline-flex shrink-0 items-center justify-center gap-1.5 rounded text-sm font-normal whitespace-nowrap transition-colors duration-100 outline-none select-none',
	"h-(--control-h) px-[calc(var(--control-px)-4px)] [&_svg:not([class*='size-'])]:size-(--icon-sm) [&>svg:first-child]:-ml-0.5",
	'focus-visible:outline-ring-inset [&_svg]:pointer-events-none [&_svg]:shrink-0',
	'text-muted not-data-selected:not-data-popup-open:hover:bg-fill-current-hover not-data-selected:not-data-popup-open:active:bg-fill-hover',
	'data-popup-open:bg-fill-selected data-popup-open:text-base-content data-selected:bg-fill-selected data-selected:text-base-content',
	'disabled:text-disabled data-disabled:text-disabled disabled:pointer-events-none'
]);

/**
 * One of the window's own tabs, in the tab band: an option of the band's track, as Safari 27's tab bar draws them
 * without glass, the current one raised in medium weight, the others in the secondary tone
 */
export const WINDOW_TAB = cn(TRACK_ITEM, 'data-selected:font-medium');
