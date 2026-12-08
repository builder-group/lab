import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import React from 'react';
import { cn } from '../lib';

/**
 * Picks one of two to four options shown side by side, such as Light, Dark and System: macOS's segmented control, a
 * regular control 24px tall, its options 20px on a 2px inset, with a plate under the chosen one that slides to the
 * next. For a choice of values only, never for switching views, which are tabs.
 */
export const SegmentedControl = <GValue extends string>(
	props: TSegmentedControlProps<GValue>
): React.ReactElement => {
	const { value, onValueChange, options, label, className } = props;
	const groupRef = React.useRef<HTMLDivElement>(null);
	const [plate, setPlate] = React.useState<{ left: number; width: number } | null>(null);

	React.useLayoutEffect(() => {
		const selected = groupRef.current?.querySelector<HTMLElement>('[data-selected]');
		if (selected != null) {
			setPlate({ left: selected.offsetLeft, width: selected.offsetWidth });
		}
	}, [value, options]);

	return (
		<ToggleGroupPrimitive
			ref={groupRef}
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
				'bg-fill-control relative flex h-(--h-control-regular) w-fit items-center rounded p-0.5',
				className
			)}
		>
			{plate != null ? (
				<span
					aria-hidden
					style={{ left: plate.left, width: plate.width }}
					className="bg-control shadow-plate duration-base ease-out-quint pointer-events-none absolute inset-y-0.5 rounded-(--radius-row) transition-[left,width] dark:shadow-none"
				/>
			) : null}
			{options.map((option) => (
				<TogglePrimitive
					key={option.value}
					value={option.value}
					data-selected={option.value === value ? '' : undefined}
					className={cn(
						'text-muted hover:text-base-content data-selected:text-base-content focus-visible:outline-ring relative flex h-full items-center justify-center rounded-(--radius-row) px-2.5 text-sm whitespace-nowrap transition-colors duration-100 outline-none select-none',
						// The sliding plate draws the chosen one; before it is measured, the option draws its own
						plate == null && 'data-selected:bg-control data-selected:shadow-plate'
					)}
				>
					{option.label}
				</TogglePrimitive>
			))}
		</ToggleGroupPrimitive>
	);
};

export interface TSegmentedControlProps<GValue extends string> {
	value: GValue;
	onValueChange: (value: GValue) => void;
	options: readonly { value: GValue; label: string }[];
	/** Names the choice for screen readers when no visible label does */
	label?: string;
	className?: string;
}
