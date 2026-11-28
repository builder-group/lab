import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/** A key or shortcut, such as ⌘K */
export const Kbd: React.FC<TKbdProps> = (props) => {
	const { variant = 'default', className, ...rest } = props;
	return <kbd data-slot="kbd" className={cn(kbdVariants({ variant }), className)} {...rest} />;
};

export type TKbdProps = React.ComponentProps<'kbd'> & VariantProps<typeof kbdVariants>;

const kbdVariants = cva(
	'rounded-kbd text-2xs inline-flex h-4 min-w-4 shrink-0 items-center justify-center px-1 font-sans font-medium tracking-normal whitespace-nowrap select-none',
	{
		variants: {
			variant: {
				default:
					'bg-secondary text-muted-foreground-1 in-data-[slot=tooltip]:bg-background/15 in-data-[slot=tooltip]:text-background/80',
				// On a primary button
				inverse: 'text-primary-foreground/80 bg-white/18'
			}
		},
		defaultVariants: { variant: 'default' }
	}
);
