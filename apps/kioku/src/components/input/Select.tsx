import { Select as SelectPrimitive } from '@base-ui/react/select';
import { cva, type VariantProps } from 'class-variance-authority';
import { Check, ChevronsUpDown } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import { OVERLAY_MOTION, OVERLAY_ROW, OVERLAY_SURFACE } from '../overlay';

/** Picks one of a few options. Like a macOS pop-up button, the list opens over the trigger at the chosen row. */
export const Select = <GValue extends string>(props: TSelectProps<GValue>): React.ReactElement => {
	const {
		value,
		onValueChange,
		options,
		placeholder,
		variant = 'field',
		size = 'sm',
		disabled,
		label,
		className
	} = props;
	return (
		<SelectPrimitive.Root
			items={options}
			value={value}
			disabled={disabled}
			onValueChange={(next) => {
				if (next != null) {
					onValueChange(next);
				}
			}}
		>
			<SelectPrimitive.Trigger
				aria-label={label}
				className={cn(selectTriggerVariants({ variant, size }), className)}
			>
				<SelectPrimitive.Value
					placeholder={placeholder}
					className="data-placeholder:text-muted-foreground-3 min-w-0 flex-1 truncate text-left"
				/>
				<SelectPrimitive.Icon className="text-icon-muted flex">
					<ChevronsUpDown className="size-3" />
				</SelectPrimitive.Icon>
			</SelectPrimitive.Trigger>
			<SelectPrimitive.Portal>
				<SelectPrimitive.Positioner sideOffset={4} className="z-[550] outline-none">
					<SelectPrimitive.Popup
						className={cn(
							OVERLAY_SURFACE,
							OVERLAY_MOTION,
							'max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto p-1'
						)}
					>
						<SelectPrimitive.List>
							{options.map((option) => (
								<SelectPrimitive.Item
									key={option.value}
									value={option.value}
									className={cn(OVERLAY_ROW, 'pr-7')}
								>
									<SelectPrimitive.ItemText className="truncate">
										{option.label}
									</SelectPrimitive.ItemText>
									<SelectPrimitive.ItemIndicator className="absolute right-2 flex">
										<Check className="text-foreground" />
									</SelectPrimitive.ItemIndicator>
								</SelectPrimitive.Item>
							))}
						</SelectPrimitive.List>
					</SelectPrimitive.Popup>
				</SelectPrimitive.Positioner>
			</SelectPrimitive.Portal>
		</SelectPrimitive.Root>
	);
};

export interface TSelectProps<GValue extends string> extends VariantProps<
	typeof selectTriggerVariants
> {
	value: GValue | null;
	onValueChange: (value: GValue) => void;
	options: readonly TSelectOption<GValue>[];
	placeholder?: string;
	disabled?: boolean;
	/** Names the field for screen readers when no visible label does */
	label?: string;
	className?: string;
}

export interface TSelectOption<GValue extends string> {
	value: GValue;
	label: string;
}

const selectTriggerVariants = cva(
	'text-foreground inline-flex min-w-0 shrink-0 items-center gap-1.5 text-sm transition-colors select-none data-disabled:opacity-55',
	{
		variants: {
			variant: {
				field:
					'bg-card border-border-2 hover:bg-card-hover data-popup-open:bg-card-hover rounded-md border-[0.5px] shadow-[inset_0_1px_0_var(--highlight-top),var(--sh-plate)]',
				ghost: 'hover:bg-secondary data-popup-open:bg-secondary rounded-md'
			},
			size: {
				sm: 'h-7 pr-1.5 pl-2',
				base: 'h-8 pr-2 pl-2.5'
			}
		},
		defaultVariants: { variant: 'field', size: 'sm' }
	}
);
