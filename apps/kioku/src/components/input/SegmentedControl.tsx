import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import React from 'react';
import { TRACK, TRACK_ITEM } from '../layout/Tabs';
import { cn } from '../lib';

/**
 * Picks one of two to four options shown side by side, such as Light, Dark and System: macOS 27's segmented control on
 * the library's track, its options of one width, the chosen one raised, see `TRACK`, at its place's control height. No
 * accent: blue stays for on, checked, focused and selected. For a choice of values only, never for switching what a
 * pane shows, which is a `Tab`, on the same track.
 */
export const SegmentedControl = <GValue extends string>(
	props: TSegmentedControlProps<GValue>
): React.ReactElement => {
	const { value, onValueChange, options, label, size, className } = props;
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
				TRACK,
				'grid w-fit auto-cols-fr grid-flow-col',
				size != null && SIZE[size],
				className
			)}
		>
			{options.map((option) => (
				<TogglePrimitive
					key={option.value}
					value={option.value}
					data-selected={option.value === value ? '' : undefined}
					className={TRACK_ITEM}
				>
					{option.label}
				</TogglePrimitive>
			))}
		</ToggleGroupPrimitive>
	);
};

// Another size than the place's
const SIZE = { regular: 'control-regular', large: 'control-large' } as const;

export interface TSegmentedControlProps<GValue extends string> {
	value: GValue;
	onValueChange: (value: GValue) => void;
	options: readonly { value: GValue; label: string }[];
	/** Names the choice for screen readers when no visible label does */
	label?: string;
	/** Another size than the place's, for a different role */
	size?: 'regular' | 'large';
	className?: string;
}
