import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import React from 'react';
import { cn } from '../lib';

/**
 * Picks one of two to four options shown side by side, such as Light, Dark and System: macOS 27's segmented control, a
 * regular control 24px tall on the control fill, its options of one width. The chosen one is filled with the accent at
 * the track's full height, with a white label, and a 1px separator stands between two neighbors that aren't chosen.
 * Native draws no hover; Kioku's other options take the hover fill under the pointer and the pressed fill while pressed,
 * as every control of Kioku's answers the pointer, and the chosen one darkens in light and lightens in dark while
 * pressed. `large`, 28, is its top bar size, a capsule as macOS's large controls are. For a choice of values only, never
 * for switching what a pane shows, which is a `Tab`.
 */
export const SegmentedControl = <GValue extends string>(
	props: TSegmentedControlProps<GValue>
): React.ReactElement => {
	const { value, onValueChange, options, label, size, className } = props;
	const isLarge = size === 'large';
	return (
		<ToggleGroupPrimitive
			aria-label={label}
			data-slot="segmented-control"
			value={[value]}
			onValueChange={(next, details) => {
				const selected = next[next.length - 1] as GValue | undefined;
				if (selected == null) {
					// One option always stays selected
					details.cancel();
					return;
				}
				onValueChange(selected);
			}}
			className={cn(
				'bg-fill-control grid w-fit auto-cols-fr grid-flow-col items-stretch',
				'h-(--control-h)',
				size != null && SIZE[size],
				isLarge ? 'rounded-full' : 'rounded',
				className
			)}
		>
			{options.map((option) => (
				<TogglePrimitive
					key={option.value}
					value={option.value}
					data-selected={option.value === value ? '' : undefined}
					className={cn(SEGMENT, isLarge ? 'rounded-full px-3.5' : 'rounded px-2.5')}
				>
					{option.label}
				</TogglePrimitive>
			))}
		</ToggleGroupPrimitive>
	);
};

// Another size than the place's
const SIZE = { regular: 'control-regular', large: 'control-large' } as const;

/*
 * An option: the label color on the track, the hover and pressed fills over it, the accent when chosen. Its separator,
 * at its start, shows only between two options that aren't chosen and aren't under the pointer, as macOS's.
 */
const SEGMENT = cn(
	'text-base-content focus-visible:outline-ring relative flex items-center justify-center text-sm whitespace-nowrap transition-colors duration-100 outline-none select-none',
	'not-data-selected:hover:bg-fill-hover not-data-selected:active:bg-fill-pressed',
	'data-selected:bg-primary data-selected:text-primary-content data-selected:active:bg-primary-pressed',
	"before:bg-separator-strong dark:before:bg-separator before:absolute before:inset-y-1.5 before:left-0 before:w-px before:content-['']",
	'first:before:hidden hover:before:hidden data-selected:before:hidden [:hover+&]:before:hidden [[data-selected]+&]:before:hidden'
);

export interface TSegmentedControlProps<GValue extends string> {
	value: GValue;
	onValueChange: (value: GValue) => void;
	options: readonly { value: GValue; label: string }[];
	/** Names the choice for screen readers when no visible label does */
	label?: string;
	/** `regular`, 24, in forms and Settings; `large`, 28, in a top bar beside its plates */
	size?: 'regular' | 'large';
	className?: string;
}
