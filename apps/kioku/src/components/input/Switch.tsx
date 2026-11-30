import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import React from 'react';
import { cn } from '@/lib';

/** Capy's switch: a muted track with a hairline when off, the primary color when on */
export const Switch: React.FC<SwitchPrimitive.Root.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<SwitchPrimitive.Root
			data-slot="switch"
			className={cn(
				SWITCH_TRACK,
				'focus-visible:outline-ring-inset outline-none data-checked:[--focus-ring:var(--primary-content)] data-disabled:cursor-not-allowed data-disabled:opacity-55',
				className
			)}
			{...rest}
		>
			<SwitchPrimitive.Thumb className={SWITCH_THUMB} />
		</SwitchPrimitive.Root>
	);
};

/**
 * The switch drawn at the end of a menu row, such as Full width in a page's menu, where the row is the control. It
 * shows `isOn`, or without it the `data-checked` of a `group/switch` around it, such as a checkbox menu item.
 */
export const SwitchMark: React.FC<{ isOn?: boolean }> = (props) => {
	const { isOn } = props;
	return (
		<span
			aria-hidden
			data-checked={isOn === true ? '' : undefined}
			className={cn(
				SWITCH_TRACK,
				'group/mark group-data-checked/switch:bg-primary group-data-checked/switch:border-transparent'
			)}
		>
			<span
				className={cn(
					SWITCH_THUMB,
					'group-data-checked/mark:translate-x-3 group-data-checked/switch:translate-x-3'
				)}
			/>
		</span>
	);
};

// The thumb is 12px in a 28 × 16px track, 1.5px from its edge
const SWITCH_TRACK =
	'border-base-content/13 bg-neutral data-checked:bg-primary duration-fast relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border-[0.5px] p-[1.5px] transition-colors data-checked:border-transparent';

const SWITCH_THUMB =
	'bg-primary-content shadow-plate duration-fast ease-out-quint block size-3 rounded-full transition-transform data-checked:translate-x-3 motion-reduce:transition-none';
