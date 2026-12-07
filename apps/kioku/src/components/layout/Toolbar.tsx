import React from 'react';
import { ChevronDownIcon } from '../display/icons';
import { Button, IconButton, type TButtonProps, type TIconButtonProps } from '../input/Button';
import { cn } from '../lib';
import { PopupSurface, type TPopupSurfaceProps } from '../overlay/PopupSurface';

/**
 * A row of tools for what is selected or hovered, on the overlay surface, Notion's: the format bar over selected text,
 * whose buttons are `large`, and a block's hover toolbar, whose buttons are `regular`, with groups split by
 * `ToolbarSeparator`. It is a `PopupSurface`, so
 * it can be placed by hand like the editor's popups. `FloatingBar`, for a mode or a selection of rows, is its own part.
 */
export const Toolbar: React.FC<TToolbarProps> = (props) => {
	const { size = 'regular', className, ...rest } = props;
	return (
		<PopupSurface
			role="toolbar"
			data-slot="toolbar"
			className={cn(
				'flex items-center',
				size === 'regular'
					? 'h-(--h-control-large) gap-px p-0.5'
					: 'h-(--h-control-xl) gap-0.5 px-1',
				className
			)}
			{...rest}
		/>
	);
};

export interface TToolbarProps extends TPopupSurfaceProps {
	/** The size of the buttons it holds */
	size?: 'regular' | 'large';
}

/**
 * An icon button of a toolbar, its label as the tooltip: `regular` in a block's toolbar, `large` over selected text,
 * with page content's 16px icon in either, as Notion's
 */
export const ToolbarButton: React.FC<TToolbarButtonProps> = (props) => {
	const { size = 'regular', className, ...rest } = props;
	return (
		<IconButton
			size={size}
			className={cn(
				"[--icon-stroke:var(--icon-stroke-row)] [&_svg:not([class*='size-'])]:size-(--icon-base)",
				size === 'regular' && 'rounded-(--radius-handle)',
				className
			)}
			{...rest}
		/>
	);
};

export type TToolbarButtonProps = Omit<TIconButtonProps, 'size' | 'shape'> & {
	size?: 'regular' | 'large';
};

/**
 * A toolbar's button that opens a list under it, such as Turn into's "Text ▾": its current choice in the text's
 * color, then a chevron
 */
export const ToolbarMenuButton: React.FC<TButtonProps> = (props) => {
	const { className, children, ...rest } = props;
	return (
		<Button
			variant="ghost"
			size="large"
			className={cn('text-base-content gap-1 text-sm', className)}
			{...rest}
		>
			{children}
			<ChevronDownIcon className="text-faint size-(--icon-xs)" />
		</Button>
	);
};

/** A hairline between a toolbar's groups */
export const ToolbarSeparator: React.FC = () => (
	<span aria-hidden className="bg-separator mx-1 h-4 w-px shrink-0" />
);
