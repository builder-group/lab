import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';
import { Tooltip } from '../overlay/Tooltip';

/**
 * A button: a variant for the look, an intent for the color role. `solid` is the raised hairline plate and the
 * default; `ghost` is for quiet toolbar and row actions; `solid` with `intent="primary"` is the one primary action.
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

// The axes, which Settings › Components shows each of
export const BUTTON_VARIANTS = [
	'solid',
	'soft',
	'ghost',
	'outline',
	'link',
	'bare',
	'segmented'
] as const;
export const BUTTON_INTENTS = ['neutral', 'primary', 'error'] as const;
export const BUTTON_SIZES = [
	'auto',
	'auto-sm',
	'auto-xs',
	'xs',
	'sm',
	'base',
	'lg',
	'icon-2xs',
	'icon-xs',
	'icon-sm',
	'icon-sm-narrow',
	'icon-base',
	'icon-bar'
] as const;
export const BUTTON_SHAPES = ['default', 'segment-start', 'segment-end'] as const;
export type TButtonVariant = (typeof BUTTON_VARIANTS)[number];
export type TButtonIntent = (typeof BUTTON_INTENTS)[number];
export type TButtonSize = (typeof BUTTON_SIZES)[number];

export const buttonVariants = cva(
	[
		'relative inline-flex w-fit shrink-0 items-center justify-center rounded whitespace-nowrap [text-box-trim:trim-both]',
		'border-[0.5px] border-transparent font-medium',
		'transition-colors duration-100 outline-none select-none',
		'focus-visible:outline-ring',
		'disabled:pointer-events-none disabled:opacity-55 data-disabled:pointer-events-none data-disabled:opacity-55',
		'[&_svg]:pointer-events-none [&_svg]:shrink-0',
		'data-selected:bg-base-content/5 data-selected:text-base-content',
		'group/button'
	],
	{
		variants: {
			variant: {
				// Disabled, a neutral fill whatever the intent, so it never reads as a soft or pressed accent
				solid:
					'disabled:bg-base-content/5 data-disabled:bg-base-content/5 disabled:text-subtle data-disabled:text-subtle border-[color:var(--intent-border-solid,var(--intent-border,color-mix(in_oklab,var(--base-content)_11%,transparent)))] bg-[var(--intent-bg,var(--base-100))] text-[var(--intent-text-on-bg,var(--base-content))] shadow-[inset_0_1px_var(--intent-highlight,var(--sh-highlight)),var(--sh-plate)] hover:bg-[color:var(--intent-bg-solid-hover,color-mix(in_oklab,var(--base-content)_4%,var(--base-100)))] active:shadow-none active:brightness-97 disabled:border-transparent disabled:opacity-100 disabled:shadow-none data-disabled:border-transparent data-disabled:opacity-100 data-disabled:shadow-none data-popup-open:bg-[color:var(--intent-bg-solid-hover,color-mix(in_oklab,var(--base-content)_4%,var(--base-100)))]',
				soft: 'bg-[color:var(--intent-bg-soft,color-mix(in_oklab,var(--base-content)_5%,transparent))] text-[var(--intent-text,var(--base-content))] hover:bg-[color:var(--intent-bg-soft-hover,color-mix(in_oklab,var(--base-content)_8%,transparent))] active:brightness-97',
				ghost:
					'inactive:data-selected:bg-base-content/4 inactive:data-selected:text-muted bg-transparent text-[var(--intent-text,var(--muted))] hover:bg-[color:var(--intent-bg-hover,color-mix(in_oklab,var(--base-content)_5%,transparent))] hover:text-[var(--intent-text-hover,var(--base-content))] active:brightness-97 data-popup-open:bg-[color:var(--intent-bg-hover,color-mix(in_oklab,var(--base-content)_5%,transparent))] data-popup-open:text-[var(--intent-text-hover,var(--base-content))]',
				outline:
					'border-[color:var(--intent-border,color-mix(in_oklab,var(--base-content)_11%,transparent))] bg-transparent text-[var(--intent-text,var(--base-content))] hover:bg-[color:var(--intent-bg-hover,color-mix(in_oklab,var(--base-content)_5%,transparent))] active:brightness-97',
				link: 'bg-transparent text-[var(--intent-text,var(--link))] underline-offset-2 hover:underline disabled:opacity-40',
				bare: 'bg-transparent text-[var(--intent-text,var(--muted))] hover:text-[var(--intent-text-hover,var(--base-content))] active:brightness-97 disabled:opacity-40 data-popup-open:text-[var(--intent-text-hover,var(--base-content))] data-selected:bg-transparent data-selected:text-[var(--intent-text-hover,var(--base-content))]',
				segmented:
					'data-selected:shadow-card bg-transparent text-[var(--intent-text,var(--muted))] hover:text-[var(--intent-text-hover,var(--base-content))] active:brightness-97 data-selected:bg-[var(--intent-bg,var(--base-100))] data-selected:text-[var(--intent-text-hover,var(--base-content))]'
			} satisfies Record<TButtonVariant, string>,
			intent: {
				neutral: '',
				// Tints twice as strong in dark, where a light one disappears
				primary:
					'[--intent-bg-hover:color-mix(in_oklab,var(--primary)_8%,transparent)] [--intent-bg-soft-hover:color-mix(in_oklab,var(--primary)_12%,transparent)] [--intent-bg-soft:color-mix(in_oklab,var(--primary)_8%,transparent)] [--intent-bg-solid-hover:color-mix(in_oklch,var(--primary)_92%,black)] [--intent-bg:var(--primary)] [--intent-border-solid:color-mix(in_oklch,var(--primary)_80%,black)] [--intent-border:color-mix(in_oklab,var(--base-content)_11%,transparent)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-hover:var(--primary-ink)] [--intent-text-on-bg:var(--primary-content)] [--intent-text:var(--primary-ink)] dark:[--intent-bg-hover:color-mix(in_oklab,var(--primary)_20%,transparent)] dark:[--intent-bg-soft-hover:color-mix(in_oklab,var(--primary)_24%,transparent)] dark:[--intent-bg-soft:color-mix(in_oklab,var(--primary)_20%,transparent)]',
				error:
					'[--intent-bg-hover:color-mix(in_oklab,var(--error)_20%,transparent)] [--intent-bg-soft-hover:color-mix(in_oklab,var(--error)_26%,transparent)] [--intent-bg-soft:color-mix(in_oklab,var(--error)_20%,transparent)] [--intent-bg-solid-hover:color-mix(in_oklch,var(--error)_92%,white)] [--intent-bg:var(--error)] [--intent-border-solid:color-mix(in_oklch,var(--error)_80%,black)] [--intent-border:color-mix(in_oklab,var(--base-content)_11%,transparent)] [--intent-highlight:oklch(1_0_0_/_0.12)] [--intent-text-hover:var(--error-ink)] [--intent-text-on-bg:var(--error-content)] [--intent-text:var(--error-ink)]'
			} satisfies Record<TButtonIntent, string>,
			size: {
				'auto': 'h-auto gap-1',
				'auto-sm': 'h-auto gap-1 text-sm',
				'auto-xs': 'h-auto gap-1 text-xs',
				'xs': "h-(--h-control-xs) gap-1.5 px-2 text-xs [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'sm': "h-(--h-control-sm) gap-1.5 px-2 text-xs [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'base':
					"h-(--h-control-base) gap-2 px-2.5 text-sm [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-base)",
				'lg': "h-(--h-control-lg) gap-2 px-4 text-sm [&_svg:first-child]:-ml-0.5 [&_svg:last-child]:-mr-0.5 [&_svg:not([class*='size-'])]:size-(--icon-base)",
				// Kioku's in-row action, such as New page inside on a sidebar row
				'icon-2xs': "size-5 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'icon-xs': "size-(--h-control-xs) [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'icon-sm': "size-(--h-control-sm) [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'icon-sm-narrow': "h-(--h-control-sm) px-1 [&_svg:not([class*='size-'])]:size-(--icon-sm)",
				'icon-base': "size-(--h-control-base) [&_svg:not([class*='size-'])]:size-(--icon-base)",
				// The window's top bars, one size in all of them
				'icon-bar': "size-(--h-bar-button) [&_svg:not([class*='size-'])]:size-(--icon-bar)"
			} satisfies Record<TButtonSize, string>,
			shape: {
				'default': '',
				'segment-start': 'rounded-r-none border-r-0 shadow-none',
				'segment-end': 'rounded-l-none shadow-none'
			} satisfies Record<(typeof BUTTON_SHAPES)[number], string>
		},
		defaultVariants: { variant: 'solid', intent: 'neutral', size: 'sm', shape: 'default' }
	}
);

/**
 * A button with only an icon, `Button size="icon-*"` with a tooltip. Its label shows as the tooltip, with
 * the shortcut if it has one. Ghost by default, like every icon button in the window's chrome.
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
		/** 20px with a 14px icon for actions inside rows, then 24, 28 and 32px; `bar` in the window's top bars */
		size?: TIconButtonSize;
	};

export const ICON_BUTTON_SIZES = ['2xs', 'xs', 'sm', 'base', 'bar'] as const;
export type TIconButtonSize = (typeof ICON_BUTTON_SIZES)[number];

const ICON_SIZES = {
	'2xs': 'icon-2xs',
	'xs': 'icon-xs',
	'sm': 'icon-sm',
	'base': 'icon-base',
	'bar': 'icon-bar'
} as const satisfies Record<TIconButtonSize, TButtonSize>;
