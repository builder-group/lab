import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/**
 * Capy's card: a raised surface with a hairline that shows in dark mode. `panel` is the window's main panel, a step
 * below cards; `rows` divides its children with hairlines.
 */
export const Card: React.FC<TCardProps> = (props) => {
	const { variant, className, ...rest } = props;
	return <div data-slot="card" className={cn(cardVariants({ variant }), className)} {...rest} />;
};

export type TCardProps = React.ComponentProps<'div'> & VariantProps<typeof cardVariants>;

export const cardVariants = cva('flex flex-col overflow-clip', {
	variants: {
		variant: {
			default:
				'bg-card shadow-card rounded-(--radius-card) border-[0.5px] border-(--card-hairline)',
			panel:
				'bg-panel shadow-card rounded-(--radius-panel) border-[0.5px] border-(--card-hairline)',
			ghost: 'rounded-(--radius-card) bg-transparent',
			rows: 'bg-card shadow-card divide-border-1 divide-y-[0.5px] rounded-(--radius-card) border-[0.5px] border-(--card-hairline)'
		}
	},
	defaultVariants: { variant: 'default' }
});
