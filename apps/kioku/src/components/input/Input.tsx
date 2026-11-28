import { Input as InputPrimitive } from '@base-ui/react/input';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

export const Input: React.FC<TInputProps> = (props) => {
	const { variant = 'field', size = 'sm', className, ...rest } = props;
	return (
		<InputPrimitive
			data-slot="input"
			className={cn(inputVariants({ variant, size }), className)}
			{...rest}
		/>
	);
};

export type TInputProps = Omit<InputPrimitive.Props, 'size'> & VariantProps<typeof inputVariants>;

export const inputVariants = cva(
	'text-foreground placeholder:text-muted-foreground-3 w-full min-w-0 bg-transparent transition-[background-color,border-color,box-shadow] outline-none disabled:opacity-55',
	{
		variants: {
			variant: {
				// A boxed field; focus draws a 1px ring inside the hairline
				field:
					'bg-card border-border-2 focus:border-ring rounded-md border-[0.5px] focus:shadow-[inset_0_0_0_0.5px_var(--ring)]',
				// Text on the surface, for table cells and inline edits
				ghost: 'hover:bg-secondary focus:bg-secondary rounded-md'
			},
			size: {
				sm: 'h-7 px-2 text-sm',
				base: 'h-8 px-2.5 text-sm'
			}
		},
		defaultVariants: { variant: 'field', size: 'sm' }
	}
);
