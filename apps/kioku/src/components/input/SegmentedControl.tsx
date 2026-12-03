import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import React from 'react';
import { cn } from '@/lib';
import { buttonVariants } from './Button';

/**
 * Picks one of two to four options shown side by side, such as Light, Dark and System. A segmented control: a
 * card under the chosen option slides to the next one.
 */
export const SegmentedControl = <GValue extends string>(
	props: TSegmentedControlProps<GValue>
): React.ReactElement => {
	const { value, onValueChange, options, size = 'sm', className } = props;
	const groupRef = React.useRef<HTMLDivElement>(null);
	const [indicator, setIndicator] = React.useState<{ left: number; width: number } | null>(null);

	React.useLayoutEffect(() => {
		const selected = groupRef.current?.querySelector<HTMLElement>('[data-selected]');
		if (selected != null) {
			setIndicator({ left: selected.offsetLeft, width: selected.offsetWidth });
		}
	}, [value, options]);

	return (
		<ToggleGroupPrimitive
			ref={groupRef}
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
				'border-base-content/11 bg-base-content/5 relative flex w-fit items-center gap-0.5 rounded-(--radius-card) border-[0.5px] p-0.5',
				size === 'xs' && 'rounded p-[1.5px]',
				className
			)}
		>
			{indicator != null ? (
				<span
					aria-hidden
					style={{ left: indicator.left, width: indicator.width }}
					className={cn(
						'bg-base-100 shadow-card duration-base ease-out-quint pointer-events-none absolute inset-y-0.5 rounded transition-[left,width]',
						size === 'xs' && 'inset-y-[1.5px]'
					)}
				/>
			) : null}
			{options.map((option) => (
				<TogglePrimitive
					key={option.value}
					value={option.value}
					data-selected={option.value === value ? '' : undefined}
					className={cn(
						buttonVariants({ variant: 'segmented', size: 'xs' }),
						// 24px in all, as a header's other xs controls, rather than 28px
						size === 'xs' && 'h-5 px-1.5',
						// The sliding card draws the chosen one
						'relative data-selected:bg-transparent data-selected:shadow-none',
						indicator == null && 'data-selected:bg-base-100 data-selected:shadow-card'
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
	/** `sm` is 28px tall, beside buttons; `xs` 24px, for a header's row of controls */
	size?: 'xs' | 'sm';
	className?: string;
}
