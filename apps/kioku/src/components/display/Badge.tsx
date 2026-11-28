import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/** A small label, such as a select value in a table cell or a count */
export const Badge: React.FC<TBadgeProps> = (props) => {
	const { variant = 'default', className, ...rest } = props;
	return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...rest} />;
};

export type TBadgeProps = React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

const badgeVariants = cva(
	'inline-flex h-5 max-w-full shrink-0 items-center truncate rounded-md px-1.5 text-xs font-medium whitespace-nowrap',
	{
		variants: {
			variant: {
				default: 'bg-secondary text-foreground',
				primary: 'bg-primary-soft text-primary-ink',
				attention: 'bg-attention/15 text-attention',
				danger: 'bg-destructive-soft text-destructive',
				success: 'bg-success/12 text-success'
			}
		},
		defaultVariants: { variant: 'default' }
	}
);
