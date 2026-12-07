import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import React from 'react';
import { cn } from '@/lib';
import { CheckIcon, MinusIcon } from '../display/icons';
import { CHECKBOX_BOX } from '../overlay/classes';

/** A 16px check box: a 1px border on the input fill, as a to-do's, filled with the primary color when checked */
export const Checkbox: React.FC<CheckboxPrimitive.Root.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<CheckboxPrimitive.Root
			data-slot="checkbox"
			className={cn(
				CHECKBOX_BOX,
				'focus-visible:outline-ring outline-none data-disabled:cursor-not-allowed data-disabled:opacity-55',
				className
			)}
			{...rest}
		>
			<CheckboxPrimitive.Indicator className="flex items-center justify-center">
				{rest.indeterminate === true ? (
					<MinusIcon className="size-(--icon-xs) [--icon-stroke:var(--icon-stroke-check)]" />
				) : (
					<CheckIcon className="size-(--icon-xs) [--icon-stroke:var(--icon-stroke-check)]" />
				)}
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	);
};
