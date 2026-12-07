import React from 'react';
import { cn } from '@/lib';
import { ChevronDownIcon } from '../display/icons';
import { Button, IconButton, type TButtonProps, type TIconButtonProps } from '../input/Button';
import { PopupSurface, type TPopupSurfaceProps } from '../overlay/PopupSurface';

/**
 * A row of tools for what is selected or hovered, on the overlay surface: the format bar over selected text (`base`,
 * 36px) and a block's hover toolbar (`sm`, 28px), with groups split by `ToolbarSeparator`. It is a `PopupSurface`, so
 * it can be placed by hand like the editor's popups. `FloatingBar`, for a mode or a selection of rows, is its own part.
 */
export const Toolbar: React.FC<TToolbarProps> = (props) => {
	const { size = 'sm', className, ...rest } = props;
	return (
		<PopupSurface
			role="toolbar"
			data-slot="toolbar"
			className={cn(
				'flex items-center',
				size === 'sm' ? 'h-(--h-control-sm) gap-px p-0.5' : 'h-9 gap-0.5 px-1',
				className
			)}
			{...rest}
		/>
	);
};

export interface TToolbarProps extends TPopupSurfaceProps {
	size?: 'sm' | 'base';
}

/** An icon button of a toolbar, its label as the tooltip: 24px in a block's toolbar, 28px over selected text */
export const ToolbarButton: React.FC<TIconButtonProps> = (props) => {
	const { size = 'xs', className, ...rest } = props;
	return (
		<IconButton
			size={size}
			className={cn(size === 'xs' && 'rounded-(--radius-handle)', className)}
			{...rest}
		/>
	);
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
			size="sm"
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
	<span aria-hidden className="bg-base-content/11 mx-1 h-4 w-px shrink-0" />
);
