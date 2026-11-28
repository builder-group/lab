import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import { Check, Minus } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import { CHECKBOX_BOX } from '../overlay';

/** Capy's 16px check box: a hairline on the input fill, filled with the primary color when checked */
export const Checkbox: React.FC<CheckboxPrimitive.Root.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<CheckboxPrimitive.Root
			data-slot="checkbox"
			className={cn(
				CHECKBOX_BOX,
				'focus-visible:outline-ring-inset outline-none data-disabled:cursor-not-allowed data-disabled:opacity-55',
				className
			)}
			{...rest}
		>
			<CheckboxPrimitive.Indicator className="flex items-center justify-center">
				{rest.indeterminate === true ? (
					<Minus className="size-3" strokeWidth={2.5} />
				) : (
					<Check className="size-3" strokeWidth={2.5} />
				)}
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	);
};
