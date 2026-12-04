import { mergeProps } from '@base-ui/react/merge-props';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { cn } from '@/lib';
import { CheckIcon } from '../display/icons';
import {
	OVERLAY_BUTTON_ROW,
	OVERLAY_LABEL,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE
} from './classes';
import { RememberFocus, useFocusReturn } from './focus-return';
import { usePortalContainer } from './portal-container';

/** A floating panel opened by its trigger. Closes on a click outside or Escape. */
export const Popover: React.FC<TPopoverProps> = (props) => {
	return <PopoverPrimitive.Root {...props} />;
};

export type TPopoverProps = PopoverPrimitive.Root.Props;

export const PopoverTrigger: React.FC<TPopoverTriggerProps> = (props) => {
	return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
};

export type TPopoverTriggerProps = PopoverPrimitive.Trigger.Props;

/**
 * A popover: the menu surface with 8px padding, at most 60% of the window high. A popover of rows, like a
 * menu, passes `p-1`. Closing gives focus back to what had it, see `useFocusReturn`.
 */
export const PopoverContent: React.FC<TPopoverContentProps> = (props) => {
	const {
		side = 'bottom',
		align = 'start',
		sideOffset = 4,
		anchor,
		collisionBoundary,
		collisionPadding = 12,
		collisionAvoidance = AVOID_COLLISIONS,
		hasArrow = false,
		finalFocus,
		className,
		children,
		...rest
	} = props;
	const focusReturn = useFocusReturn();
	return (
		<PopoverPrimitive.Portal container={usePortalContainer()}>
			<PopoverPrimitive.Positioner
				side={side}
				align={align}
				sideOffset={hasArrow && typeof sideOffset === 'number' ? sideOffset + 4 : sideOffset}
				anchor={anchor}
				collisionBoundary={collisionBoundary}
				collisionPadding={collisionPadding}
				collisionAvoidance={collisionAvoidance}
				className="z-(--z-overlay-content) outline-none"
			>
				<PopoverPrimitive.Popup
					data-slot="popover"
					className={cn(
						OVERLAY_SURFACE,
						OVERLAY_MOTION,
						'max-h-[min(60dvh,var(--available-height))] max-w-(--available-width) overflow-y-auto p-2',
						className
					)}
					finalFocus={finalFocus ?? focusReturn.finalFocus}
					{...rest}
				>
					<RememberFocus onOpen={focusReturn.remember} />
					{hasArrow ? (
						// eslint-disable-next-line design/no-raw-px -- the arrow sits half its 10px square outside the edge
						<PopoverPrimitive.Arrow className="border-base-content/11 bg-overlay size-2.5 rotate-45 data-[side=bottom]:-top-[5px] data-[side=bottom]:border-t-[0.5px] data-[side=bottom]:border-l-[0.5px] data-[side=left]:-right-[5px] data-[side=left]:border-t-[0.5px] data-[side=left]:border-r-[0.5px] data-[side=right]:-left-[5px] data-[side=right]:border-b-[0.5px] data-[side=right]:border-l-[0.5px] data-[side=top]:-bottom-[5px] data-[side=top]:border-r-[0.5px] data-[side=top]:border-b-[0.5px]" />
					) : null}
					{children}
				</PopoverPrimitive.Popup>
			</PopoverPrimitive.Positioner>
		</PopoverPrimitive.Portal>
	);
};

/**
 * `anchor` places the popover against another element than its trigger, such as a table cell; the collision props
 * keep it inside an area other than the window, such as the block menu inside the page
 */
export type TPopoverContentProps = PopoverPrimitive.Popup.Props &
	Pick<
		PopoverPrimitive.Positioner.Props,
		| 'side'
		| 'align'
		| 'sideOffset'
		| 'anchor'
		| 'collisionBoundary'
		| 'collisionPadding'
		| 'collisionAvoidance'
	> & {
		hasArrow?: boolean;
	};

// Slides along its side and flips to the other, but never to another axis
const AVOID_COLLISIONS = { fallbackAxisSide: 'none' } as const;

/**
 * A 28px row in a popover that acts like a menu item, such as Sort or Hide in a column's popover: a plain button,
 * highlighted on hover and keyboard focus. `isChecked` marks the current choice with a check at its end.
 */
export const PopoverItem: React.FC<TPopoverItemProps> = (props) => {
	const { intent = 'neutral', isChecked = false, className, children, ...rest } = props;
	return (
		<button
			type="button"
			data-slot="popover-item"
			data-intent={intent}
			className={cn(OVERLAY_ROW, OVERLAY_BUTTON_ROW, isChecked && 'pr-7', className)}
			{...rest}
		>
			{children}
			{isChecked ? <CheckIcon className="text-base-content absolute right-2" /> : null}
		</button>
	);
};

export interface TPopoverItemProps extends React.ComponentProps<'button'> {
	intent?: 'neutral' | 'error';
	/** The current choice, such as a filter's chosen value */
	isChecked?: boolean;
}

export const PopoverSeparator: React.FC<{ className?: string }> = (props) => {
	return (
		<div
			role="separator"
			data-slot="menu-separator"
			className={cn(OVERLAY_SEPARATOR, props.className)}
		/>
	);
};

/** A small heading above a group of rows in a popover; a `label` where it ticks the group, such as a status filter's */
export const PopoverLabel: React.FC<useRender.ComponentProps<'div'>> = (props) => {
	const { render, className, ...rest } = props;
	return useRender({
		defaultTagName: 'div',
		render,
		props: mergeProps<'div'>({ className: cn(OVERLAY_LABEL, className) }, rest)
	});
};
