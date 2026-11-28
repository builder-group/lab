import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';
import { Tooltip } from '../display';

export const Button: React.FC<TButtonProps> = (props) => {
	const { variant = 'ghost', size = 'sm', className, ...rest } = props;
	return (
		<ButtonPrimitive
			data-slot="button"
			className={cn(buttonVariants({ variant, size }), className)}
			{...rest}
		/>
	);
};

export type TButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants>;

export const buttonVariants = cva(
	'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[color,background-color,filter] duration-100 select-none active:not-aria-[haspopup]:brightness-97 disabled:pointer-events-none disabled:opacity-55 data-disabled:pointer-events-none data-disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0',
	{
		variants: {
			variant: {
				// Raised: a hairline, a top highlight in dark mode and a soft plate shadow
				solid:
					'bg-card text-foreground border-border-2 hover:bg-card-hover data-popup-open:bg-card-hover border-[0.5px] shadow-[inset_0_1px_0_var(--highlight-top),var(--sh-plate)]',
				primary:
					'bg-primary text-primary-foreground hover:bg-primary/92 shadow-[inset_0_1px_0_oklch(100%_0_0/0.12),var(--sh-plate)]',
				soft: 'bg-secondary text-foreground hover:bg-secondary-hover data-popup-open:bg-secondary-hover',
				ghost:
					'text-muted-foreground-1 hover:bg-secondary hover:text-foreground data-popup-open:bg-secondary data-popup-open:text-foreground',
				outline:
					'border-border-2 text-foreground hover:bg-secondary data-popup-open:bg-secondary border-[0.5px]',
				danger: 'text-destructive hover:bg-destructive-soft'
			},
			size: {
				xs: "h-6 gap-1 rounded-md px-2 text-xs [&_svg:not([class*='size-'])]:size-3.5",
				sm: "h-7 gap-1.5 rounded-md px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3.5",
				base: "h-8 gap-1.5 rounded-md px-3 text-sm [&_svg:not([class*='size-'])]:size-4"
			}
		},
		defaultVariants: { variant: 'ghost', size: 'sm' }
	}
);

/** A button with only an icon. Its label shows as a tooltip, with the shortcut if it has one. */
export const IconButton: React.FC<TIconButtonProps> = (props) => {
	const { label, shortcut, variant = 'ghost', size = 'sm', className, ...rest } = props;
	return (
		<Tooltip content={label} shortcut={shortcut}>
			<ButtonPrimitive
				data-slot="icon-button"
				aria-label={label}
				className={cn(buttonVariants({ variant }), iconSizes({ size }), className)}
				{...rest}
			/>
		</Tooltip>
	);
};

export type TIconButtonProps = Omit<ButtonPrimitive.Props, 'aria-label'> &
	Pick<VariantProps<typeof buttonVariants>, 'variant'> &
	VariantProps<typeof iconSizes> & {
		label: string;
		shortcut?: string;
	};

const iconSizes = cva('rounded-md px-0', {
	variants: {
		size: {
			'2xs': "size-5 [&_svg:not([class*='size-'])]:size-3.5",
			'xs': "size-6 [&_svg:not([class*='size-'])]:size-3.5",
			'sm': "size-7 [&_svg:not([class*='size-'])]:size-4"
		}
	},
	defaultVariants: { size: 'sm' }
});
