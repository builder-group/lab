import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import React from 'react';
import { cn } from '../lib';

/**
 * A switch, macOS's mini switch, the size System Settings' rows use: a 36 × 16 track, the accent when on and a strong
 * fill when off, with a white 20 × 12 pill that travels 12px. A single emphasized setting is a switch; a setting
 * with settings under it is a `Checkbox`, as the HIG says.
 */
export const Switch: React.FC<SwitchPrimitive.Root.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<SwitchPrimitive.Root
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

// The track is 36 × 16 with the thumb 2px in, so its 20 × 12 pill travels the 12px between its ends
const SWITCH_TRACK =
	'bg-fill-strong data-checked:bg-primary duration-fast relative inline-flex h-4 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors';

const SWITCH_THUMB =
	'duration-fast ease-out-quint block h-3 w-5 rounded-full bg-white shadow-[0_0.5px_1px_oklch(0%_0_0/0.3)] transition-transform data-checked:translate-x-3 motion-reduce:transition-none';
