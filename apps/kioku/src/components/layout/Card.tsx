import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '../lib';

/**
 * A card: a raised surface with a hairline that shows in dark mode. `panel` is the window's main panel, a step below
 * cards, with one edge in both themes, the card's shadow line, since in dark a rim inside it beside that line draws a
 * double edge against the window, and the cards' clear border, so its content sits where a card's does; `rows` divides
 * its children with hairlines and draws its edge as a border, `--card-edge-line`, so a group of settings keeps all four
 * sides on a 1x screen.
 */
export const Card: React.FC<TCardProps> = (props) => {
	const { variant, className, ...rest } = props;
	return <div data-slot="card" className={cn(cardVariants({ variant }), className)} {...rest} />;
};

export type TCardProps = React.ComponentProps<'div'> & VariantProps<typeof cardVariants>;

// The looks, which Settings › Components shows each of
export const CARD_VARIANTS = ['default', 'panel', 'ghost', 'rows'] as const;

export const cardVariants = cva('flex flex-col overflow-clip', {
	variants: {
		variant: {
			default:
				'bg-base-100 shadow-card rounded-(--radius-card) border-[0.5px] border-(--card-edge)',
			panel: 'bg-base-200 shadow-card rounded-(--radius-panel) border-[0.5px] border-transparent',
			ghost: 'rounded-(--radius-card) bg-transparent',
			rows: 'bg-base-100 divide-separator divide-y-[0.5px] rounded-(--radius-card) border-[0.5px] border-(--card-edge-line) shadow-(--card-edge-shadow)'
		} satisfies Record<(typeof CARD_VARIANTS)[number], string>
	},
	defaultVariants: { variant: 'default' }
});
