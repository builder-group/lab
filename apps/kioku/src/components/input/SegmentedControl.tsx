import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import React from 'react';
import { cn } from '../lib';

/**
 * Picks one of two to four options shown side by side, such as Light, Dark and System: macOS's segmented control, a
 * regular control 24px tall, its options 20px on a 2px inset, with a plate under the chosen one that slides to the
 * next. `large`, 28, is its top bar size, a capsule as the bar's plates are. For a choice of values only, never for
 * switching views, which are tabs.
 */
export const SegmentedControl = <GValue extends string>(
	props: TSegmentedControlProps<GValue>
): React.ReactElement => {
	const { value, onValueChange, options, label, size = 'regular', className } = props;
	const isLarge = size === 'large';
	const groupRef = React.useRef<HTMLDivElement>(null);
	const [plate, setPlate] = React.useState<{ left: number; width: number } | null>(null);

	React.useLayoutEffect(() => {
		const group = groupRef.current;
		if (group == null) {
			return;
		}
		const measure = (): void => {
			const selected = group.querySelector<HTMLElement>('[data-selected]');
			if (selected != null) {
				setPlate({ left: selected.offsetLeft, width: selected.offsetWidth });
			}
		};
		measure();
		// Again when its options change width, as with Interface size
		const observer = new ResizeObserver(measure);
		observer.observe(group);
		return () => observer.disconnect();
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
				'bg-fill-control relative flex w-fit items-center p-0.5',
				isLarge ? 'h-(--h-control-large) rounded-full' : 'h-(--h-control-regular) rounded',
				className
			)}
		>
			{plate != null ? (
				<span
					aria-hidden
					style={{ left: plate.left, width: plate.width }}
					className={cn(
						'bg-control shadow-plate duration-base ease-out-quint pointer-events-none absolute inset-y-0.5 transition-[left,width] dark:shadow-none',
						isLarge ? 'rounded-full' : 'rounded-(--radius-row)'
					)}
				/>
			) : null}
			{options.map((option) => (
				<TogglePrimitive
					key={option.value}
					value={option.value}
					data-selected={option.value === value ? '' : undefined}
					className={cn(
						'text-muted hover:text-base-content data-selected:text-base-content focus-visible:outline-ring relative flex h-full items-center justify-center px-2.5 text-sm whitespace-nowrap transition-colors duration-100 outline-none select-none',
						// The sliding plate draws the chosen one; before it is measured, the option draws its own
						isLarge ? 'rounded-full px-3' : 'rounded-(--radius-row)',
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
	/** `regular`, 24, in forms and Settings; `large`, 28, in a top bar beside its plates */
	size?: 'regular' | 'large';
	className?: string;
}
