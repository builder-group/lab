import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';
import { Tooltip } from '../display/Tooltip';

/**
 * Capy's button: a variant for the look, an intent for the colour. `solid` is the raised hairline plate and the
 * default; `ghost` is for quiet toolbar and row actions; `solid` with `intent="accent"` is the one primary action.
 * `data-selected` marks the current one of a group, such as an open panel's button.
 */
export const Button: React.FC<TButtonProps> = (props) => {
	const { variant, intent, size, shape, className, ...rest } = props;
	return (
		<ButtonPrimitive
			data-slot="button"
			className={cn(buttonVariants({ variant, intent, size, shape }), className)}
			{...rest}
		/>
	);
};

export type TButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants>;

export const buttonVariants = cva(
	[
		'relative inline-flex w-fit shrink-0 items-center justify-center rounded whitespace-nowrap [text-box-trim:trim-both]',
		'border-[0.5px] border-transparent font-medium',
		'transition-colors duration-100 outline-none select-none',
		'focus-visible:outline-ring-inset',
		'disabled:pointer-events-none disabled:opacity-55 data-disabled:pointer-events-none data-disabled:opacity-55',
		'[&_svg]:pointer-events-none [&_svg]:shrink-0',
		'data-selected:bg-secondary data-selected:text-foreground',
		'group/button'
	],
	{
		variants: {
			variant: {
				// Disabled, a neutral fill whatever the intent, so it never reads as a soft or pressed accent
				solid:
					'disabled:bg-secondary data-disabled:bg-secondary disabled:text-muted-foreground-2 data-disabled:text-muted-foreground-2 border-[var(--intent-border-solid,var(--intent-border,var(--border-2)))] bg-[var(--intent-bg,var(--button))] text-[var(--intent-text-on-bg,var(--fg))] shadow-[inset_0_1px_var(--intent-highlight,var(--highlight-top)),var(--sh-plate)] [--focus-ring:var(--intent-text-on-bg,var(--ring))] hover:bg-[var(--intent-bg-solid-hover,var(--button-hover))] active:shadow-none active:brightness-97 disabled:border-transparent disabled:opacity-100 disabled:shadow-none data-disabled:border-transparent data-disabled:opacity-100 data-disabled:shadow-none data-popup-open:bg-[var(--intent-bg-solid-hover,var(--button-hover))]',
				soft: 'bg-[var(--intent-bg-soft,var(--secondary))] text-[var(--intent-text,var(--fg))] hover:bg-[var(--intent-bg-soft-hover,var(--secondary-hover))] active:brightness-97',
				ghost:
					'inactive:data-selected:bg-secondary/50 inactive:data-selected:text-muted-foreground-1 bg-transparent text-[var(--intent-text,var(--muted-foreground-1))] hover:bg-[var(--intent-bg-hover,var(--secondary))] hover:text-[var(--intent-text-hover,var(--fg))] active:brightness-97 data-popup-open:bg-[var(--intent-bg-hover,var(--secondary))] data-popup-open:text-[var(--intent-text-hover,var(--fg))]',
				outline:
					'border-[var(--intent-border,var(--border-2))] bg-transparent text-[var(--intent-text,var(--fg))] hover:bg-[var(--intent-bg-hover,var(--secondary))] active:brightness-97',
				link: 'bg-transparent text-[var(--intent-text,var(--text-link))] underline-offset-2 hover:underline disabled:opacity-40',
				bare: 'bg-transparent text-[var(--intent-text,var(--muted-foreground-1))] hover:text-[var(--intent-text-hover,var(--fg))] active:brightness-97 disabled:opacity-40 data-popup-open:text-[var(--intent-text-hover,var(--fg))] data-selected:bg-transparent data-selected:text-[var(--intent-text-hover,var(--fg))]',
				inverse:
					'bg-[var(--intent-bg,var(--inverse))] text-[var(--intent-text-on-bg,var(--inverse-text))] hover:bg-[var(--intent-bg-solid-hover,var(--inverse-hover))] active:brightness-95 disabled:opacity-50 data-selected:bg-[var(--intent-bg,var(--inverse))] data-selected:text-[var(--intent-text-on-bg,var(--inverse-text))]',
				segmented:
					'data-selected:shadow-card bg-transparent text-[var(--intent-text,var(--segmented-foreground))] hover:text-[var(--intent-text-hover,var(--fg))] active:brightness-97 data-selected:bg-[var(--intent-bg,var(--card))] data-selected:text-[var(--intent-text-hover,var(--fg))]'
			},
			intent: {
				neutral: '',
				accent:
					'[--intent-bg-hover:var(--primary-soft)] [--intent-bg-soft-hover:var(--primary-soft-hover)] [--intent-bg-soft:var(--primary-soft)] [--intent-bg-solid-hover:color-mix(in_oklch,var(--primary)_92%,black)] [--intent-bg:var(--primary)] [--intent-border-solid:color-mix(in_oklch,var(--primary)_80%,black)] [--intent-border:var(--border-2)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-hover:var(--primary-ink)] [--intent-text-on-bg:var(--primary-text)] [--intent-text:var(--primary-ink)]',
				danger:
					'[--intent-bg-hover:var(--destructive-soft)] [--intent-bg-soft-hover:var(--destructive-soft-hover)] [--intent-bg-soft:var(--destructive-soft)] [--intent-bg-solid-hover:color-mix(in_oklch,var(--destructive)_92%,white)] [--intent-bg:var(--destructive)] [--intent-border-solid:color-mix(in_oklch,var(--destructive)_80%,black)] [--intent-border:var(--border-2)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-hover:var(--destructive)] [--intent-text-on-bg:var(--destructive-text)] [--intent-text:var(--destructive)]'
			},
			size: {
				'auto': 'h-auto gap-1',
				'auto-sm': 'h-auto gap-1 text-sm',
				'auto-xs': 'h-auto gap-1 text-xs',
				'xs': "h-(--h-control-xs) gap-1.5 px-2 text-xs [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-xs)",
				'sm': "h-(--h-control-sm) gap-1.5 px-2 text-xs [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'base':
					"h-(--h-control-base) gap-2 px-2.5 text-sm [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-base)",
				'lg': "h-(--h-control-lg) gap-2 px-4 text-sm [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-base)",
				// Kioku's in-row action, such as New page inside on a sidebar row
				'icon-2xs': "size-5 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'icon-xs': "size-(--h-control-xs) [&_svg:not([class*='size-'])]:size-(--icon-xs)",
				'icon-sm': "size-(--h-control-sm) [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'icon-sm-narrow': "h-(--h-control-sm) px-1 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'icon-base': "size-(--h-control-base) [&_svg:not([class*='size-'])]:size-(--icon-base)"
			},
			shape: {
				'default': '',
				'segment-start': 'rounded-r-none border-r-0 shadow-none',
				'segment-end': 'rounded-l-none shadow-none'
			}
		},
		defaultVariants: { variant: 'solid', intent: 'neutral', size: 'sm', shape: 'default' }
	}
);

/**
 * A button with only an icon, Capy's `Button size="icon-*"` with a tooltip. Its label shows as the tooltip, with
 * the shortcut if it has one. Ghost by default, like every icon button in Capy's chrome.
 */
export const IconButton: React.FC<TIconButtonProps> = (props) => {
	const { label, shortcut, variant = 'ghost', intent, size = 'sm', className, ...rest } = props;
	return (
		<Tooltip content={label} shortcut={shortcut}>
			<ButtonPrimitive
				data-slot="icon-button"
				aria-label={label}
				className={cn(
					buttonVariants({ variant, intent, size: ICON_SIZES[size ?? 'sm'] }),
					className
				)}
				{...rest}
			/>
		</Tooltip>
	);
};

export type TIconButtonProps = Omit<ButtonPrimitive.Props, 'aria-label'> &
	Pick<VariantProps<typeof buttonVariants>, 'variant' | 'intent'> & {
		label: string;
		shortcut?: string;
		/** 20px with a 14px icon for actions inside rows, then Capy's 24, 28 and 32px */
		size?: keyof typeof ICON_SIZES;
	};

const ICON_SIZES = {
	'2xs': 'icon-2xs',
	'xs': 'icon-xs',
	'sm': 'icon-sm',
	'base': 'icon-base'
} as const;
