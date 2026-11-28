import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import { Check } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';

/** A 14px check box, filled with the primary color when checked */
export const Checkbox: React.FC<CheckboxPrimitive.Root.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<CheckboxPrimitive.Root
			data-slot="checkbox"
			className={cn(
				'border-border-3 data-checked:bg-primary data-checked:border-primary inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border transition-colors duration-100 data-disabled:opacity-55',
				className
			)}
			{...rest}
		>
			<CheckboxPrimitive.Indicator className="text-primary-foreground flex">
				<Check className="size-2.5" strokeWidth={3} />
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	);
};
