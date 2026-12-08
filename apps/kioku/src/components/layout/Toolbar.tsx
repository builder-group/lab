import React from 'react';
import { ChevronDownIcon } from '../display/icons';
import { Button, IconButton, type TButtonProps, type TIconButtonProps } from '../input/Button';
import { cn } from '../lib';
import { PopupSurface, type TPopupSurfaceProps } from '../overlay/PopupSurface';

/**
 * A row of tools for what is selected or hovered, on the overlay surface: the format bar over selected text and a
 * block's hover toolbar alike, one content toolbar at the regular size, 28 with its 24 buttons, groups split by
 * `ToolbarSeparator`. It is a rounded rectangle concentric with its buttons' plates, `--radius-toolbar`, Notion's shape,
 * so content chrome reads apart from the window's capsules. It is a `PopupSurface`, so it can be placed by hand like
 * the editor's popups. `FloatingBar`, for a mode or a selection of rows, is its own part.
 */
export const Toolbar: React.FC<TPopupSurfaceProps> = (props) => {
	const { className, ...rest } = props;
	return (
		<PopupSurface
			role="toolbar"
			data-slot="toolbar"
			className={cn(
				'flex h-(--h-control-large) items-center gap-px rounded-(--radius-toolbar) p-(--toolbar-inset)',
				className
			)}
			{...rest}
		/>
	);
};

/**
 * An icon button of a toolbar, its label as the tooltip, with page content's 16px icon, as Notion's, on the regular
 * control's plate, which the toolbar's corners follow
 */
export const ToolbarButton: React.FC<TToolbarButtonProps> = (props) => {
	const { className, ...rest } = props;
	return (
		<IconButton
			size="regular"
			className={cn(
				"[--icon-stroke:var(--icon-stroke-row)] [&_svg:not([class*='size-'])]:size-(--icon-base)",
				className
			)}
			{...rest}
		/>
	);
};

export type TToolbarButtonProps = Omit<TIconButtonProps, 'size' | 'shape'>;

/**
 * A toolbar's button that opens a list under it, such as Turn into's "Text ⌄": its current choice in the text's color,
 * then a ⌄ in the faint tone. `regular` in a content toolbar, with a 12px ⌄; `large` in the window's top bars, as tall
 * as their buttons, with the controls' 14px ⌄ and a plate as close around an icon as a top bar's icon buttons are.
 */
export const ToolbarMenuButton: React.FC<TToolbarMenuButtonProps> = (props) => {
	const { size = 'regular', className, children, ...rest } = props;
	return (
		<Button
			variant="ghost"
			size={size}
			className={cn(
				'text-base-content text-sm',
				size === 'large' ? 'gap-0.5 px-1.5' : 'gap-1',
				className
			)}
			{...rest}
		>
			{children}
			<ChevronDownIcon
				className={cn('text-faint', size === 'large' ? 'size-(--icon-sm)' : 'size-(--icon-xs)')}
			/>
		</Button>
	);
};

export type TToolbarMenuButtonProps = Omit<TButtonProps, 'size'> & {
	size?: (typeof TOOLBAR_MENU_BUTTON_SIZES)[number];
};

// The axis, which Settings › Components shows each of
export const TOOLBAR_MENU_BUTTON_SIZES = ['regular', 'large'] as const;

/** A hairline between a toolbar's groups */
export const ToolbarSeparator: React.FC = () => (
	<span aria-hidden data-slot="toolbar-separator" className="bg-separator mx-1 h-4 w-px shrink-0" />
);
