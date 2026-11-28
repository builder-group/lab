import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import React from 'react';
import { cn } from '@/lib';
import {
	OVERLAY_LABEL,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE
} from '../overlay';

/** A floating panel opened by its trigger. Closes on a click outside or Escape. */
export const Popover: React.FC<TPopoverProps> = (props) => {
	return <PopoverPrimitive.Root {...props} />;
};

export type TPopoverProps = PopoverPrimitive.Root.Props;

export const PopoverTrigger: React.FC<TPopoverTriggerProps> = (props) => {
	return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
};

export type TPopoverTriggerProps = PopoverPrimitive.Trigger.Props;

export const PopoverContent: React.FC<TPopoverContentProps> = (props) => {
	const { side = 'bottom', align = 'start', sideOffset = 4, anchor, className, ...rest } = props;
	return (
		<PopoverPrimitive.Portal>
			<PopoverPrimitive.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
				anchor={anchor}
				className="z-[550]"
			>
				<PopoverPrimitive.Popup
					data-slot="popover"
					className={cn(
						OVERLAY_SURFACE,
						OVERLAY_MOTION,
						'max-h-(--available-height) max-w-(--available-width) overflow-y-auto p-1',
						className
					)}
					{...rest}
				/>
			</PopoverPrimitive.Positioner>
		</PopoverPrimitive.Portal>
	);
};

/** `anchor` places the popover against another element than its trigger, such as a table cell */
export type TPopoverContentProps = PopoverPrimitive.Popup.Props &
	Pick<PopoverPrimitive.Positioner.Props, 'side' | 'align' | 'sideOffset' | 'anchor'>;

export const PopoverClose: React.FC<PopoverPrimitive.Close.Props> = (props) => {
	return <PopoverPrimitive.Close {...props} />;
};

/** A 28px row in a popover that acts like a menu item, such as Sort or Hide in a column's popover */
export const PopoverItem: React.FC<TPopoverItemProps> = (props) => {
	const { variant = 'default', className, ...rest } = props;
	return (
		<button
			type="button"
			data-slot="popover-item"
			className={cn(
				OVERLAY_ROW,
				'hover:bg-popover-hover focus-visible:bg-popover-hover',
				variant === 'danger' && 'text-destructive [&_svg]:text-destructive',
				className
			)}
			{...rest}
		/>
	);
};

export interface TPopoverItemProps extends React.ComponentProps<'button'> {
	variant?: 'default' | 'danger';
}

export const PopoverSeparator: React.FC<{ className?: string }> = (props) => {
	return <div role="separator" className={cn(OVERLAY_SEPARATOR, props.className)} />;
};

/** A small heading above a group of rows in a popover */
export const PopoverLabel: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div className={cn(OVERLAY_LABEL, className)} {...rest} />;
};
