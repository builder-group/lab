import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import React from 'react';
import { cn } from '@/lib';
import { OVERLAY_MOTION, OVERLAY_SURFACE } from '../overlay';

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
	const { side = 'bottom', align = 'start', sideOffset = 4, className, ...rest } = props;
	return (
		<PopoverPrimitive.Portal>
			<PopoverPrimitive.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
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

export type TPopoverContentProps = PopoverPrimitive.Popup.Props &
	Pick<PopoverPrimitive.Positioner.Props, 'side' | 'align' | 'sideOffset'>;

export const PopoverClose: React.FC<PopoverPrimitive.Close.Props> = (props) => {
	return <PopoverPrimitive.Close {...props} />;
};
