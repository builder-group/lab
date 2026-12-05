import { Input as InputPrimitive } from '@base-ui/react/input';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/**
 * A text field: a hairline on the input fill, with a 1px edge in primary inside it while it has the caret. `ghost` shows
 * its edge only on hover and focus, for titles renamed in place; `blank` has none; `cell` is Kioku's hover fill for
 * values edited in a list.
 */
export const Input: React.FC<TInputProps> = (props) => {
	const { variant, size, font, className, ...rest } = props;
	return (
		<InputPrimitive
			data-slot="input"
			className={cn(inputVariants({ variant, size, font }), className)}
			{...rest}
		/>
	);
};

export type TInputProps = Omit<InputPrimitive.Props, 'size'> & VariantProps<typeof inputVariants>;

// The axes, which Settings › Components shows each of
export const INPUT_VARIANTS = ['default', 'blank', 'ghost', 'cell'] as const;
export const INPUT_SIZES = ['xs', 'sm', 'base'] as const;
export const INPUT_FONTS = ['sans', 'mono', 'numeric'] as const;
export type TInputVariant = (typeof INPUT_VARIANTS)[number];

export const inputVariants = cva(
	'text-base-content placeholder:text-faint selection:bg-primary/20 aria-invalid:border-error w-full min-w-0 rounded text-sm font-normal outline-none disabled:cursor-not-allowed disabled:opacity-55',
	{
		variants: {
			variant: {
				default: 'bg-base-100 border-base-content/11 focus:outline-field border-[0.5px]',
				blank: 'border-0 bg-transparent',
				ghost:
					'duration-fast hover:border-base-content/11 hover:bg-base-100 focus:border-base-content/11 focus:bg-base-100 focus:outline-field placeholder:text-base-content [field-sizing:content] w-auto border-[0.5px] border-transparent bg-transparent font-medium text-ellipsis transition-[border-color,background-color]',
				cell: 'hover:bg-base-content/5 focus:bg-base-content/5 bg-transparent transition-colors'
			} satisfies Record<TInputVariant, string>,
			size: {
				xs: 'h-(--h-control-xs) px-1.5 text-xs',
				sm: 'h-(--h-control-sm) px-2',
				base: 'h-(--h-control-base) px-2.5'
			} satisfies Record<(typeof INPUT_SIZES)[number], string>,
			font: {
				sans: '',
				mono: 'font-mono text-xs',
				numeric: 'tabular-nums'
			} satisfies Record<(typeof INPUT_FONTS)[number], string>
		},
		defaultVariants: { variant: 'default', size: 'base', font: 'sans' }
	}
);

/** A field with an icon at its start, such as a search field */
export const InputGroup: React.FC<TInputGroupProps> = (props) => {
	const { icon, className, ...rest } = props;
	return (
		<div className="relative inline-flex w-full">
			<span className="text-faint pointer-events-none absolute top-1/2 left-2 flex -translate-y-1/2 [&_svg]:size-(--icon-sm)">
				{icon}
			</span>
			<Input className={cn('pl-7', className)} {...rest} />
		</div>
	);
};

export type TInputGroupProps = TInputProps & { icon: React.ReactNode };

/** A multi-line field, growing with its text from one control height */
export const Textarea: React.FC<TTextareaProps> = (props) => {
	const { variant = 'default', className, ...rest } = props;
	return (
		<textarea
			data-slot="textarea"
			className={cn(
				'text-base-content selection:bg-primary/20 placeholder:text-faint aria-invalid:border-error w-full min-w-0 resize-none outline-none disabled:cursor-not-allowed disabled:opacity-55',
				variant === 'default'
					? 'bg-base-100 border-base-content/11 focus:outline-field [field-sizing:content] min-h-(--h-control-base) rounded border-[0.5px] px-2.5 py-1.5 text-sm font-normal'
					: '[field-sizing:content] border-0 bg-transparent p-0 text-sm font-normal',
				className
			)}
			{...rest}
		/>
	);
};

export type TTextareaProps = React.ComponentProps<'textarea'> & { variant?: 'default' | 'blank' };
