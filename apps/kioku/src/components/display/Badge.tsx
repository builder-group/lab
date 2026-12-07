import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { ChipRemove } from './chip-remove';

/**
 * A pill in a color role: a hairline on the button fill by default, `ghost` as plain colored text and `filled` as a
 * solid plate. `tint` is a soft fill in the color, for select options and statuses as Notion shows them. With
 * `onRemove` a × inside it, at its end, removes the value, as a `Chip`'s does.
 */
export const Badge: React.FC<TBadgeProps> = (props) => {
	const { variant, size, color, onRemove, removeLabel, className, children, ...rest } = props;
	const { labels } = useLibrary();
	return (
		<span
			data-slot="badge"
			className={cn(
				badgeVariants({ variant, size, color }),
				onRemove != null && 'gap-0.5 pr-0.5',
				className
			)}
			{...rest}
		>
			{children}
			{onRemove != null ? (
				<ChipRemove label={removeLabel ?? labels.remove} onRemove={onRemove} />
			) : null}
		</span>
	);
};

export type TBadgeProps = Omit<React.ComponentProps<'span'>, 'color'> &
	VariantProps<typeof badgeVariants> & {
		onRemove?: () => void;
		/** The ×'s name, such as "Remove Beta" */
		removeLabel?: string;
	};

// The axes, which Settings › Components shows each of
export const BADGE_VARIANTS = ['default', 'ghost', 'filled', 'tint'] as const;
export const BADGE_SIZES = ['base', 'sm', 'xs', 'count', 'auto'] as const;
export const BADGE_COLORS = [
	'neutral',
	'primary',
	'secondary',
	'accent',
	'info',
	'success',
	'warning',
	'error'
] as const;
export type TBadgeVariant = (typeof BADGE_VARIANTS)[number];
export type TBadgeSize = (typeof BADGE_SIZES)[number];
export type TBadgeColor = (typeof BADGE_COLORS)[number];

export const badgeVariants = cva(
	'inline-flex w-fit max-w-full shrink-0 items-center justify-center truncate rounded-full text-xs font-normal whitespace-nowrap [text-box-trim:trim-both] [&_svg]:shrink-0',
	{
		variants: {
			variant: {
				default:
					'border-separator bg-base-100 border-[0.5px] text-[var(--intent-text,var(--base-content))]',
				ghost: 'bg-transparent text-[var(--intent-text,var(--muted))]',
				filled:
					'border-[0.5px] border-[color:var(--intent-border-solid,var(--intent-border,var(--separator)))] bg-[var(--intent-bg,var(--base-100))] text-[var(--intent-text-on-bg,var(--base-content))] shadow-[inset_0_1px_var(--intent-highlight,var(--sh-highlight)),var(--sh-plate)]',
				tint: 'bg-[color:color-mix(in_oklch,var(--intent-bg,var(--subtle))_16%,transparent)] text-[var(--intent-text,var(--base-content))]'
			} satisfies Record<TBadgeVariant, string>,
			size: {
				base: "h-(--h-badge-base) gap-1 px-2 [&_svg:first-child]:-ml-0.5 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				sm: "h-(--h-badge-sm) gap-1 px-1.5 [&_svg:first-child]:-ml-0.5 [&_svg:not([class*='size-'])]:size-(--icon-xs)",
				xs: "h-(--h-badge-xs) gap-1 px-1.5 [&_svg:first-child]:-ml-0.5 [&_svg:not([class*='size-'])]:size-(--icon-xs)",
				count:
					'h-(--h-badge-count) min-w-0 px-0 text-xs font-bold proportional-nums [text-box-trim:none]',
				auto: "h-auto gap-1 px-0.5 [&_svg:not([class*='size-'])]:size-(--icon-xs)"
			} satisfies Record<TBadgeSize, string>,
			color: {
				neutral: '',
				primary:
					'[--intent-bg:var(--primary)] [--intent-border-solid:color-mix(in_oklch,var(--primary)_80%,black)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-on-bg:var(--primary-content)] [--intent-text:var(--primary-ink)]',
				secondary:
					'[--intent-bg:var(--secondary)] [--intent-text-on-bg:var(--secondary-content)] [--intent-text:var(--secondary)]',
				accent:
					'[--intent-bg:var(--accent)] [--intent-text-on-bg:var(--accent-content)] [--intent-text:var(--accent)]',
				info: '[--intent-bg:var(--info)] [--intent-text-on-bg:var(--info-content)] [--intent-text:var(--info)]',
				success:
					'[--intent-bg:var(--success)] [--intent-text-on-bg:var(--success-content)] [--intent-text:var(--success)]',
				warning:
					'[--intent-bg:var(--warning)] [--intent-text-on-bg:var(--warning-content)] [--intent-text:var(--warning-ink)]',
				error:
					'[--intent-bg:var(--error)] [--intent-border-solid:color-mix(in_oklch,var(--error)_80%,black)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-on-bg:var(--error-content)] [--intent-text:var(--error-ink)]'
			} satisfies Record<TBadgeColor, string>
		},
		defaultVariants: { variant: 'default', size: 'base', color: 'neutral' }
	}
);
