import React from 'react';
import { ChevronDownIcon } from '../display/icons';
import { Button, IconButton, type TButtonProps, type TIconButtonProps } from '../input/Button';
import { cn } from '../lib';
import { PopupSurface, type TPopupSurfaceProps } from '../overlay/PopupSurface';

/**
 * The one bar of tools in the app, wherever it sits: over selected text, in a block's corner, beside a change, or
 * floating at a page's foot as `FloatingBar`, where only its place differs. It is a group, so its buttons are boxes
 * `--h-toolbar` high side by side, each drawing its fills on a plate `--group-inset` inside its box, `group-plate`, as
 * a capsule's and a track's do, and the bar is a rounded rectangle concentric with those plates, `--radius-toolbar`,
 * Notion's shape, so content chrome reads apart from the window's capsules. `controls-toolbar` sizes what it holds: a
 * large control's plates with the regular control's text and corners, and the content tool's glyph, 16 in the label
 * color, beside a label too. Groups are split by `ToolbarSeparator`.
 *
 * A block's hover tools and the tools over selected text sit on a plate, the overlay surface, and can be placed by hand
 * like the editor's popups, see `PopupSurface`: one kind of plate for every block's tools, as Notion draws its image's
 * and its code's alike. `variant="quiet"` is the same plate with its glyphs and labels in the secondary tone, for tools
 * over a block's own text, as Notion's code block's Language, Copy and ⋯ are, so they recede beside the code they
 * float over. `variant="bare"` draws the bar without the plate, in the secondary tone, for tools in the page's margin
 * or on a row of their own, as a file row's, where nothing sits under them.
 */
export const Toolbar: React.FC<TToolbarProps> = (props) => {
	const { variant = 'default', className, ...rest } = props;
	if (variant === 'bare') {
		const {
			placement: _placement,
			layer: _layer,
			origin: _origin,
			isKeepingFocus: _keeping,
			...bare
		} = rest;
		return (
			<div
				role="toolbar"
				data-slot="toolbar"
				data-variant="bare"
				className={cn(BARE_GROUP, className)}
				{...bare}
			/>
		);
	}
	return (
		<PopupSurface
			role="toolbar"
			data-slot="toolbar"
			data-variant={variant}
			className={cn(variant === 'quiet' ? QUIET_GROUP : TOOLBAR_GROUP, className)}
			{...rest}
		/>
	);
};

export type TToolbarProps = TPopupSurfaceProps & {
	/**
	 * `default` on a plate; `quiet` on the plate with muted glyphs, over a block's own text; `bare` without a plate, in
	 * the page's margin or a row of its own
	 */
	variant?: TToolbarVariant;
};

// The axis, which Settings › Components shows each of
export const TOOLBAR_VARIANTS = ['default', 'quiet', 'bare'] as const;
export type TToolbarVariant = (typeof TOOLBAR_VARIANTS)[number];

/**
 * The bar's group without its surface: `--h-toolbar` high, its buttons boxes as tall with their plates inset by
 * `group-plate`, at the bar's corner so the plate's is the regular control's. A popup that is a row of a toolbar's
 * buttons, such as a block's Align choices, draws its row with it.
 */
export const TOOLBAR_GROUP = cn(
	'controls-toolbar',
	'[&>button]:group-plate flex h-(--h-toolbar) min-w-0 items-center rounded-(--radius-toolbar) [&>button]:h-full [&>button]:rounded-(--radius-toolbar)'
);

// The same with muted glyphs, its own controls in place of `controls-toolbar`, so no order of rules picks a glyph
const BARE_GROUP = cn(
	'controls-toolbar-bare',
	'[&>button]:group-plate flex h-(--h-toolbar) min-w-0 items-center rounded-(--radius-toolbar) [&>button]:h-full [&>button]:rounded-(--radius-toolbar)'
);

// The quiet bar's group, on the plate
const QUIET_GROUP = BARE_GROUP;

/**
 * An icon button of a toolbar, its label as the tooltip, with the toolbar's glyph, on a plate 4px wider than tall,
 * Notion's 32 by 28, `--w-toolbar-button` with its inset. Its glyph is in the text's color on a plate, as a content
 * toolbar's tools are Notion's and macOS's, not a quiet ghost's secondary tone, so a disabled tool's dimmed icon reads
 * as disabled; on a quiet or a bare toolbar it is in the secondary tone.
 */
export const ToolbarButton: React.FC<TToolbarButtonProps> = (props) => {
	const { className, ...rest } = props;
	return (
		<IconButton className={cn('h-(--h-toolbar) w-(--w-toolbar-button)', className)} {...rest} />
	);
};

export type TToolbarButtonProps = Omit<TIconButtonProps, 'size' | 'shape'>;

/**
 * A toolbar's button that opens a list under it, such as Turn into's "Text ⌄": its current choice in the text's color,
 * the secondary tone on a quiet or a bare toolbar, then a ⌄ in the faint tone, at its place's size: in a toolbar with a 12px ⌄; in
 * the window's top bars as tall as their buttons, with the controls' 14px ⌄ and a plate as close around an icon as a
 * top bar's icon buttons are.
 */
export const ToolbarMenuButton: React.FC<TToolbarMenuButtonProps> = (props) => {
	const { size, className, children, ...rest } = props;
	return (
		<Button
			variant="ghost"
			size={size}
			className={cn(
				'hover:text-base-content data-popup-open:text-base-content gap-(--menu-button-gap) px-(--menu-button-px) text-sm text-[var(--toolbar-label,var(--base-content))]',
				className
			)}
			{...rest}
		>
			{children}
			<ChevronDownIcon className="text-faint size-(--control-mark)" />
		</Button>
	);
};

export type TToolbarMenuButtonProps = Omit<TButtonProps, 'size'> & {
	/** Another size than the place's, for a different role */
	size?: (typeof TOOLBAR_MENU_BUTTON_SIZES)[number];
};

// The axis, which Settings › Components shows each of
export const TOOLBAR_MENU_BUTTON_SIZES = ['regular', 'large'] as const;

/** A hairline between a toolbar's groups, `--w-toolbar-separator` with the room on its sides */
export const ToolbarSeparator: React.FC = () => (
	<span
		aria-hidden
		data-slot="toolbar-separator"
		className="bg-separator mx-[calc((var(--w-toolbar-separator)-1px)/2)] h-4 w-px shrink-0"
	/>
);
