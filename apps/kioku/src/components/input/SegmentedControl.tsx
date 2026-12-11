import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import React from 'react';
import { TRACK, TRACK_ITEM } from '../internal';
import { cn } from '../lib';

/**
 * Picks one of two to four options shown side by side, at its place's control height, its options of one width. By
 * default it is the library's track with the chosen option raised, see `TRACK`, the look of navigation, tabs and
 * modes, for a choice that changes what a pane or a sheet shows. `variant="form"` is macOS 27's segmented control in a
 * form, measured in System Settings: the chosen segment filled with the accent at full height with its label in white,
 * a hairline between two that aren't chosen, for a value set in a settings row such as Theme, so a setting reads as a
 * Mac's setting and not as a switch of views.
 */
export const SegmentedControl = <GValue extends string>(
	props: TSegmentedControlProps<GValue>
): React.ReactElement => {
	const { value, onValueChange, options, label, variant = 'default', size, className } = props;
	return (
		<ToggleGroupPrimitive
			aria-label={label}
			data-slot="segmented-control"
			data-variant={variant}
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
				variant === 'form' && 'overflow-hidden',
				className
			)}
		>
			{options.map((option) => (
				<TogglePrimitive
					key={option.value}
					value={option.value}
					data-current={option.value === value ? '' : undefined}
					className={variant === 'form' ? FORM_ITEM : TRACK_ITEM}
				>
					{option.label}
				</TogglePrimitive>
			))}
		</ToggleGroupPrimitive>
	);
};

// Another size than the place's
const SIZE = { regular: 'control-regular', large: 'control-large' } as const;

// The axis, which Settings › Components shows each of
export const SEGMENTED_CONTROL_VARIANTS = ['default', 'form'] as const;
export type TSegmentedControlVariant = (typeof SEGMENTED_CONTROL_VARIANTS)[number];

/*
 * A form's segment, macOS 27's: the label in the label color on the track, the chosen one on the accent at the track's
 * full height and corner with a white label, and a hairline at its end, inset by a quarter of the height, unless it or
 * the next one is chosen. No hover, as native's has none; pressed darkens it as a push button does.
 */
const FORM_ITEM = cn(
	'relative inline-flex shrink-0 items-center justify-center rounded-(--control-radius) px-[calc(var(--control-px)-2px)] text-sm font-normal whitespace-nowrap outline-none select-none',
	'text-base-content active:bg-fill-hover',
	'data-current:bg-primary data-current:text-primary-content',
	"not-last:after:bg-separator-strong not-last:after:absolute not-last:after:inset-y-1/4 not-last:after:right-0 not-last:after:w-px not-last:after:content-['']",
	'data-current:after:hidden [&:has(+[data-current])]:after:hidden',
	'focus-visible:outline-ring-inset disabled:text-disabled data-disabled:text-disabled disabled:pointer-events-none'
);

export interface TSegmentedControlProps<GValue extends string> {
	value: GValue;
	onValueChange: (value: GValue) => void;
	options: readonly { value: GValue; label: string }[];
	/** Names the choice for screen readers when no visible label does */
	label?: string;
	/** `default`, the track of navigation, or `form`, a setting's value as macOS 27's form draws it */
	variant?: TSegmentedControlVariant;
	/** Another size than the place's, for a different role */
	size?: 'regular' | 'large';
	className?: string;
}
