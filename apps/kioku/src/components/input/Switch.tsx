import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import React from 'react';
import type { TWithIsDisabled } from '../internal';
import { cn } from '../lib';

/**
 * A switch, macOS's mini switch, the size System Settings' rows use, measured on macOS 27: a 36 × 16 track, the
 * accent when on and the off fill when off, with a white 22 × 14 pill 1px in that travels 12px. A single emphasized
 * setting is a switch; a setting with settings under it is a `Checkbox`, as the HIG says.
 */
export const Switch: React.FC<TSwitchProps> = (props) => {
	const { isDisabled, className, ...rest } = props;
	return (
		<SwitchPrimitive.Root
			disabled={isDisabled}
			data-slot="switch"
			className={cn(
				SWITCH_TRACK,
				'focus-visible:outline-ring outline-none data-disabled:opacity-50',
				className
			)}
			{...rest}
		>
			<SwitchPrimitive.Thumb className={SWITCH_THUMB} />
		</SwitchPrimitive.Root>
	);
};

export type TSwitchProps = TWithIsDisabled<SwitchPrimitive.Root.Props>;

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
			className={cn(SWITCH_TRACK, 'group/mark group-data-checked/switch:bg-primary')}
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

// The track is 36 × 16 with the thumb 1px in, so its 22 × 14 pill travels the 12px between its ends
const SWITCH_TRACK =
	'ui-scaled bg-fill-off data-checked:bg-primary duration-fast relative inline-flex h-4 w-9 shrink-0 items-center rounded-full p-px transition-colors';

const SWITCH_THUMB =
	'duration-fast ease-out-quint block h-3.5 w-5.5 rounded-full bg-white shadow-[0_0.5px_1px_oklch(0%_0_0/0.3)] transition-transform data-checked:translate-x-3 motion-reduce:transition-none';
