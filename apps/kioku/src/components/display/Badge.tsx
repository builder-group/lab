import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/**
 * Capy's pill: a hairline on the button fill by default, `ghost` as plain coloured text and `filled` as a solid
 * plate. `tint` is Kioku's own, a soft fill in the colour for Notion-style select options and statuses.
 */
export const Badge: React.FC<TBadgeProps> = (props) => {
	const { variant, size, color, className, ...rest } = props;
	return (
		<span
			data-slot="badge"
			className={cn(badgeVariants({ variant, size, color }), className)}
			{...rest}
		/>
	);
};

export type TBadgeProps = Omit<React.ComponentProps<'span'>, 'color'> &
	VariantProps<typeof badgeVariants>;

export const badgeVariants = cva(
	'inline-flex w-fit max-w-full shrink-0 items-center justify-center truncate rounded-full text-xs font-normal whitespace-nowrap [text-box-trim:trim-both] [&_svg]:shrink-0',
	{
		variants: {
			variant: {
				default: 'border-border-2 bg-button border-[0.5px] text-[var(--intent-text,var(--fg))]',
				ghost: 'bg-transparent text-[var(--intent-text,var(--muted-foreground-1))]',
				filled:
					'border-[0.5px] border-[var(--intent-border-solid,var(--intent-border,var(--border-2)))] bg-[var(--intent-bg,var(--button))] text-[var(--intent-text-on-bg,var(--fg))] shadow-[inset_0_1px_var(--intent-highlight,var(--highlight-top)),var(--sh-plate)]',
				tint: 'bg-[color-mix(in_oklch,var(--intent-bg,var(--muted-foreground-2))_16%,transparent)] text-[var(--intent-text,var(--fg))]'
			},
			size: {
				base: "h-(--h-badge-base) gap-1 px-2 [&_svg:first-child]:-ml-0.5 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				sm: "h-(--h-badge-sm) gap-1 px-1.5 [&_svg:first-child]:-ml-0.5 [&_svg:not([class*='size-'])]:size-(--icon-xs)",
				xs: "h-(--h-badge-xs) gap-1 px-1.5 [&_svg:first-child]:-ml-0.5 [&_svg:not([class*='size-'])]:size-(--icon-xs)",
				count:
					'text-count-chip h-(--h-badge-count) min-w-0 px-0 font-bold proportional-nums [text-box-trim:none]',
				auto: "h-auto gap-1 px-0.5 [&_svg:not([class*='size-'])]:size-(--icon-xs)"
			},
			color: {
				neutral: '',
				accent:
					'[--intent-bg:var(--primary)] [--intent-border-solid:color-mix(in_oklch,var(--primary)_80%,black)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:var(--primary-ink)]',
				danger:
					'[--intent-bg:var(--destructive)] [--intent-border-solid:color-mix(in_oklch,var(--destructive)_80%,black)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-on-bg:var(--destructive-text)] [--intent-text:var(--destructive)]',
				warning:
					'[--intent-bg:var(--warning)] [--intent-text-on-bg:light-dark(var(--fg),var(--bg))] [--intent-text:var(--warning-fg)]',
				success:
					'[--intent-bg:var(--success)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:light-dark(var(--success),color-mix(in_oklch,var(--success)_72%,white))]',
				info: '[--intent-bg:var(--info)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:var(--info)]',
				purple:
					'[--intent-bg:var(--purple)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:var(--purple)]',
				pink: '[--intent-bg:var(--pink)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:var(--pink)]',
				orange:
					'[--intent-bg:var(--orange)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:var(--orange)]',
				lime: '[--intent-bg:var(--lime)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:var(--lime)]'
			}
		},
		defaultVariants: { variant: 'default', size: 'base', color: 'neutral' }
	}
);
