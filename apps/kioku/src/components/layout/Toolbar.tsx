import { Separator as SeparatorPrimitive } from '@base-ui/react/separator';
import { Toolbar as ToolbarPrimitive } from '@base-ui/react/toolbar';
import React from 'react';
import { ChevronDownIcon } from '../display/icons';
import { Button, IconButton, type TButtonProps, type TIconButtonProps } from '../input/Button';
import { ToolbarItemsContext } from '../internal';
import { cn } from '../lib';
import { PopupSurface, type TPopupSurfaceProps } from '../overlay/PopupSurface';

/**
 * The one bar of tools in the app, wherever it sits: over selected text, in a block's corner, beside a change, or
 * floating at a page's foot as `FloatingBar`, where only its place differs. It is a group, so its buttons are boxes
 * `--h-toolbar` high side by side, each drawing its fills on a plate `--group-inset` inside its box, `group-plate`, as
 * a capsule's and a track's do, and the bar is a rounded rectangle concentric with those plates, `--radius-toolbar`,
 * Notion's shape, so content chrome reads apart from the window's capsules. `controls-toolbar` sizes what it holds:
 * the regular control, as everything in the page takes, where the window's bars take the large one. Groups are split by
 * `ToolbarSeparator`.
 *
 * It sits on a plate, the overlay surface, and can be placed by hand like the editor's popups, see `PopupSurface`. Its
 * tools are a menu's 16 in the label color over what the person selected, as Notion's and as a format bar's are. Over a
 * block, `variant="block"`, which the pointer only passes over, they are 14 in the secondary tone, `glyph-block`, so
 * they recede beside what they float over. On a card or a row of content, `variant="card"`, a block's bar is a control
 * high, so it fits a line of either. `variant="bare"` draws a block's tools without the plate, in the
 * page's margin or on a row of their own, as a file row's, where nothing sits under them.
 *
 * It is Base UI's toolbar, one Tab stop: ← and → move among the buttons it holds, round from the last to the first,
 * passing over separators, and Tab leaves it from the one last focused. Every `Button` and `IconButton` inside is one of
 * its items with no prop, a popup's trigger too, see `PlainButton`; a disabled one stays focusable, as a toolbar's do.
 */
export const Toolbar: React.FC<TToolbarProps> = (props) => {
	const {
		variant = 'default',
		placement,
		layer,
		origin,
		isKeepingFocus,
		className,
		onKeyDown,
		onFocus,
		children,
		...rest
	} = props;
	const isBare = variant === 'bare';
	return (
		<ToolbarPrimitive.Root
			data-slot="toolbar"
			data-variant={variant}
			className={cn(
				isBare ? BLOCK_TOOLBAR_GROUP : ['shadow-toolbar', SURFACE_GROUPS[variant]],
				className
			)}
			render={
				isBare
					? undefined
					: (rootProps) => (
							<PopupSurface
								{...rootProps}
								placement={placement}
								layer={layer}
								origin={origin}
								isKeepingFocus={isKeepingFocus}
							/>
						)
			}
			// The arrows move among its items only from its items: not from a popup it opened, whose keys and focus reach it
			// through React's portal, nor from text being edited in it
			onKeyDown={(event) => {
				onKeyDown?.(event);
				if (isFromElsewhere(event)) {
					event.preventBaseUIHandler();
				}
			}}
			onFocus={(event) => {
				onFocus?.(event);
				if (isFromElsewhere(event)) {
					event.preventBaseUIHandler();
				}
			}}
			{...rest}
		>
			<ToolbarItemsContext value>{children}</ToolbarItemsContext>
		</ToolbarPrimitive.Root>
	);
};

export type TToolbarProps = TPopupSurfaceProps & {
	/**
	 * `default` in the label color, over a selection; `block` in the secondary tone, over a block; `card` a block's a
	 * control high, on a card or a row of content; `bare` a block's without the plate, in the page's margin or a row of
	 * its own
	 */
	variant?: TToolbarVariant;
};

// The axis, which Settings › Components shows each of
export const TOOLBAR_VARIANTS = ['default', 'block', 'card', 'bare'] as const;
export type TToolbarVariant = (typeof TOOLBAR_VARIANTS)[number];

/**
 * The bar's group without its surface: `--h-toolbar` high, its buttons boxes as tall with their plates inset by
 * `group-plate`, at the bar's corner so the plate's is the regular control's
 */
const GROUP =
	'[&>button]:group-plate flex h-(--h-toolbar) min-w-0 items-center rounded-(--radius-toolbar) [&>button]:h-full [&>button]:rounded-(--radius-toolbar)';

const TOOLBAR_GROUP = cn('controls-toolbar', GROUP);

/**
 * A block's, with its own controls in place of `controls-toolbar`, so no order of rules picks a glyph. A popup that is
 * a row of its buttons, such as a block's Align choices, draws its row with it.
 */
export const BLOCK_TOOLBAR_GROUP = cn('controls-toolbar-block', GROUP);

const SURFACE_GROUPS: Record<Exclude<TToolbarVariant, 'bare'>, string> = {
	default: TOOLBAR_GROUP,
	block: BLOCK_TOOLBAR_GROUP,
	card: cn('controls-toolbar-card', GROUP)
};

/**
 * An icon button of a toolbar, its label as the tooltip, with the toolbar's glyph: a box as wide as the bar is tall,
 * so two sit as far apart as two of a database's bar, with a regular control's plate in it
 */
export const ToolbarButton: React.FC<TToolbarButtonProps> = (props) => {
	const { className, ...rest } = props;
	return <IconButton className={cn('size-(--h-toolbar)', className)} {...rest} />;
};

export type TToolbarButtonProps = Omit<TIconButtonProps, 'size' | 'shape'>;

/**
 * A toolbar's button that opens a list under it, such as Turn into's "Text ⌄": its current choice in the text's color,
 * the secondary tone over a block, then a ⌄ in the faint tone, at its place's size: in a toolbar with a 12px ⌄; in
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
			<ChevronDownIcon className="text-faint size-(--control-mark) [--icon-stroke:var(--icon-stroke-control)]" />
		</Button>
	);
};

export type TToolbarMenuButtonProps = Omit<TButtonProps, 'size'> & {
	/** Another size than the place's, for a different role */
	size?: (typeof TOOLBAR_MENU_BUTTON_SIZES)[number];
};

// The axis, which Settings › Components shows each of
export const TOOLBAR_MENU_BUTTON_SIZES = ['regular', 'large'] as const;

/** A hairline between a toolbar's groups, which the arrows pass over */
export const ToolbarSeparator: React.FC = () => (
	<SeparatorPrimitive
		orientation="vertical"
		data-slot="toolbar-separator"
		className="bg-separator mx-1 h-4 w-px shrink-0"
	/>
);

/** Whether an event reached a toolbar from outside its items: from a popup in a portal, or from text being edited */
function isFromElsewhere(event: React.SyntheticEvent<HTMLElement>): boolean {
	const { target } = event;
	return (
		!(target instanceof Node && event.currentTarget.contains(target)) ||
		(target instanceof HTMLElement && target.isContentEditable)
	);
}
