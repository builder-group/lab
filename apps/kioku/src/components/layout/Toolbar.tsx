import React from 'react';
import { ChevronDownIcon } from '../display/icons';
import { Button, IconButton, type TButtonProps, type TIconButtonProps } from '../input/Button';
import { cn } from '../lib';
import { PopupSurface, type TPopupSurfaceProps } from '../overlay/PopupSurface';

/**
 * A row of tools for what is selected or hovered, on the overlay surface: the format bar over selected text and a
 * block's hover toolbar alike, one content toolbar at the regular size, 28 with its 24 buttons, groups split by
 * `ToolbarSeparator`. It is a `PopupSurface`, so it can be placed by hand like the editor's popups. `FloatingBar`, for a
 * mode or a selection of rows, is its own part.
 */
export const Toolbar: React.FC<TPopupSurfaceProps> = (props) => {
	const { className, ...rest } = props;
	return (
		<PopupSurface
			role="toolbar"
			data-slot="toolbar"
			className={cn('flex h-(--h-control-large) items-center gap-px p-0.5', className)}
			{...rest}
		/>
	);
};

/** An icon button of a toolbar, its label as the tooltip, with page content's 16px icon, as Notion's */
export const ToolbarButton: React.FC<TToolbarButtonProps> = (props) => {
	const { className, ...rest } = props;
	return (
		<IconButton
			size="regular"
			className={cn(
				"rounded-(--radius-handle) [--icon-stroke:var(--icon-stroke-row)] [&_svg:not([class*='size-'])]:size-(--icon-base)",
				className
			)}
			{...rest}
		/>
	);
};

export type TToolbarButtonProps = Omit<TIconButtonProps, 'size' | 'shape'>;

/**
 * A toolbar's button that opens a list under it, such as Turn into's "Text ▾": its current choice in the text's
 * color, then a chevron
 */
export const ToolbarMenuButton: React.FC<Omit<TButtonProps, 'size'>> = (props) => {
	const { className, children, ...rest } = props;
	return (
		<Button
			variant="ghost"
			size="regular"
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
	<span aria-hidden data-slot="toolbar-separator" className="bg-separator mx-1 h-4 w-px shrink-0" />
);
