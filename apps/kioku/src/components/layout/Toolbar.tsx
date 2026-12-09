import React from 'react';
import { ChevronDownIcon } from '../display/icons';
import { Button, IconButton, type TButtonProps, type TIconButtonProps } from '../input/Button';
import { cn } from '../lib';
import { PopupSurface, type TPopupSurfaceProps } from '../overlay/PopupSurface';

/**
 * A row of tools for what is selected or hovered, on the overlay surface: the format bar over selected text and a
 * block's hover toolbar alike, one content toolbar with Notion's targets, `controls-toolbar`: buttons the large
 * control's height at the regular control's corners with the content tool's glyph, 2px apart, groups split by
 * `ToolbarSeparator`. It is a group, so it is a rounded rectangle concentric with its buttons' plates, `--group-inset`
 * around them, `--h-toolbar` high and `--radius-toolbar`, Notion's shape, so content chrome reads apart from the
 * window's capsules. It is a `PopupSurface`, so it can be placed by hand like
 * the editor's popups. `FloatingBar`, for a mode or a selection of rows, is its own part.
 */
export const Toolbar: React.FC<TPopupSurfaceProps> = (props) => {
	const { className, ...rest } = props;
	return (
		<PopupSurface
			role="toolbar"
			data-slot="toolbar"
			className={cn(
				'controls-toolbar flex h-(--h-toolbar) items-center gap-0.5 rounded-(--radius-toolbar) p-(--group-inset)',
				className
			)}
			{...rest}
		/>
	);
};

/**
 * An icon button of a toolbar, its label as the tooltip, with the toolbar's content tool glyph, on a plate 4px wider
 * than tall, Notion's 32 by 28, at the regular control's corners, which the toolbar's corners follow. Its glyph is in
 * the text's color, as a content toolbar's tools are Notion's and macOS's, not a quiet ghost's secondary tone, so a
 * disabled tool's dimmed icon reads as disabled.
 */
export const ToolbarButton: React.FC<TToolbarButtonProps> = (props) => {
	const { className, ...rest } = props;
	return <IconButton className={cn('w-[calc(var(--control-h)+4px)]', className)} {...rest} />;
};

export type TToolbarButtonProps = Omit<TIconButtonProps, 'size' | 'shape'>;

/**
 * A toolbar's button that opens a list under it, such as Turn into's "Text ⌄": its current choice in the text's color,
 * then a ⌄ in the faint tone, at its place's size: in a content toolbar with a 12px ⌄; in the window's top bars as tall
 * as their buttons, with the controls' 14px ⌄ and a plate as close around an icon as a top bar's icon buttons are.
 */
export const ToolbarMenuButton: React.FC<TToolbarMenuButtonProps> = (props) => {
	const { size, className, children, ...rest } = props;
	return (
		<Button
			variant="ghost"
			size={size}
			className={cn(
				'text-base-content gap-(--menu-button-gap) px-(--menu-button-px) text-sm',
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

/** A hairline between a toolbar's groups */
export const ToolbarSeparator: React.FC = () => (
	<span aria-hidden data-slot="toolbar-separator" className="bg-separator mx-1 h-4 w-px shrink-0" />
);
