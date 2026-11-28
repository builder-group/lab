import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import React from 'react';
import { cn } from '@/lib';

/** Picks one of two to four options shown side by side, such as Light, Dark and System */
export const SegmentedControl = <GValue extends string>(
	props: TSegmentedControlProps<GValue>
): React.ReactElement => {
	const { value, onValueChange, options, className } = props;
	return (
		<ToggleGroupPrimitive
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
				'bg-secondary inline-flex h-7 items-center gap-0.5 rounded-md p-0.5',
				className
			)}
		>
			{options.map((option) => (
				<TogglePrimitive
					key={option.value}
					value={option.value}
					className="text-muted-foreground-1 hover:text-foreground data-pressed:bg-card data-pressed:text-foreground inline-flex h-6 items-center rounded-[5px] px-2.5 text-xs font-medium transition-colors duration-100 data-pressed:shadow-[inset_0_1px_0_var(--highlight-top),var(--sh-plate)]"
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
	className?: string;
}
