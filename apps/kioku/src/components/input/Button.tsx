import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn, renderPlainButton } from '../lib';
import { Tooltip } from '../overlay/Tooltip';

/**
 * A button, macOS's push button and its relatives: a variant for the look, an intent for the color role and a size
 * from AppKit's control sizes. `solid` is the push button and the default, `ghost` a borderless toolbar or row action,
 * `solid` with `intent="primary"` the one default action of a surface. `data-selected` marks the current one of a
 * group, such as an open panel's button. A click leaves focus where it was, see `renderPlainButton`.
 */
export const Button: React.FC<TButtonProps> = (props) => {
	const { variant, intent, size, shape, className, ...rest } = props;
	return (
		<ButtonPrimitive
			data-slot="button"
			render={renderPlainButton}
			className={cn(buttonVariants({ variant, intent, size, shape }), className)}
			{...rest}
		/>
	);
};

export type TButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants>;

// The axes, which Settings › Components shows each of
export const BUTTON_VARIANTS = ['solid', 'soft', 'ghost', 'outline', 'link', 'bare'] as const;
export const BUTTON_INTENTS = ['neutral', 'primary', 'error'] as const;
export const BUTTON_SIZES = ['auto', 'small', 'regular', 'large', 'xl'] as const;
export const BUTTON_SHAPES = ['default', 'segment-start', 'segment-end'] as const;
export type TButtonVariant = (typeof BUTTON_VARIANTS)[number];
export type TButtonIntent = (typeof BUTTON_INTENTS)[number];
export type TButtonSize = (typeof BUTTON_SIZES)[number];
export type TButtonShape = (typeof BUTTON_SHAPES)[number];

/*
 * The states, one token each: `fill-hover` under the pointer, `fill-pressed` while pressed or while the button's popup
 * shows, `fill-selected` for the current one. A solid button darkens by the same fills over its own. Disabled keeps the
 * fill and draws the label and the glyph at the disabled text color, as AppKit does.
 */
export const buttonVariants = cva(
	[
		'group/button relative inline-flex w-fit shrink-0 items-center justify-center rounded font-normal whitespace-nowrap',
		'border-[0.5px] border-transparent transition-colors duration-100 outline-none select-none',
		'focus-visible:outline-ring',
		'[&_svg]:pointer-events-none [&_svg]:shrink-0',
		'disabled:text-disabled data-disabled:text-disabled disabled:pointer-events-none data-disabled:pointer-events-none'
	],
	{
		variants: {
			variant: {
				// macOS's push button: a plate on a hairline with a soft shadow, the label's color on it
				solid: [
					'bg-[var(--intent-bg,var(--control))] text-[var(--intent-text-on-bg,var(--base-content))]',
					'border-[color:var(--intent-border,var(--separator))] shadow-[inset_0_1px_var(--intent-highlight,var(--sh-highlight)),var(--sh-plate)]',
					'hover:bg-[image:linear-gradient(var(--fill-hover),var(--fill-hover))] active:bg-[image:linear-gradient(var(--fill-pressed),var(--fill-pressed))] data-popup-open:bg-[image:linear-gradient(var(--fill-pressed),var(--fill-pressed))]',
					'disabled:shadow-none data-disabled:shadow-none'
				],
				// A filled button without a plate, such as a chip that adds
				soft: 'bg-[var(--intent-soft,var(--fill-hover))] text-[var(--intent-text,var(--base-content))] hover:bg-[var(--intent-soft-hover,var(--fill-pressed))] active:bg-[var(--intent-soft-hover,var(--fill-selected))]',
				// macOS's toolbar item: no bezel, a fill only under the pointer, while pressed and when selected
				ghost:
					'hover:bg-fill-hover active:bg-fill-pressed data-popup-open:bg-fill-pressed data-selected:bg-fill-selected bg-transparent text-[var(--intent-text,var(--muted))] hover:text-[var(--intent-text,var(--base-content))] data-popup-open:text-[var(--intent-text,var(--base-content))] data-selected:text-[var(--intent-text,var(--base-content))]',
				outline:
					'hover:bg-fill-hover active:bg-fill-pressed data-popup-open:bg-fill-pressed border-separator-strong bg-transparent text-[var(--intent-text,var(--base-content))]',
				link: 'bg-transparent text-[var(--intent-text,var(--link))] underline-offset-2 hover:underline',
				// Only its content, inside a row or a chip: color alone for its states
				bare: 'bg-transparent text-[var(--intent-text,var(--muted))] hover:text-[var(--intent-text,var(--base-content))] active:text-[var(--intent-text,var(--base-content))] data-popup-open:text-[var(--intent-text,var(--base-content))] data-selected:text-[var(--intent-text,var(--base-content))]'
			} satisfies Record<TButtonVariant, string | string[]>,
			intent: {
				neutral: '',
				// The accent: a filled default button, and as text on a ghost, soft or link one
				primary:
					'[--intent-bg:var(--primary)] [--intent-border:transparent] [--intent-highlight:oklch(1_0_0_/_0.16)] [--intent-soft-hover:color-mix(in_oklab,var(--primary)_18%,transparent)] [--intent-soft:color-mix(in_oklab,var(--primary)_12%,transparent)] [--intent-text-on-bg:var(--primary-content)] [--intent-text:var(--primary-ink)] disabled:[--intent-bg:var(--fill-pressed)] disabled:[--intent-text-on-bg:var(--disabled)] data-disabled:[--intent-bg:var(--fill-pressed)] data-disabled:[--intent-text-on-bg:var(--disabled)]',
				// What can't be undone: red as the fill of a solid one and as the text of the others
				error:
					'[--intent-bg:var(--error)] [--intent-border:transparent] [--intent-highlight:oklch(1_0_0_/_0.16)] [--intent-soft-hover:color-mix(in_oklab,var(--error)_26%,transparent)] [--intent-soft:color-mix(in_oklab,var(--error)_18%,transparent)] [--intent-text-on-bg:var(--error-content)] [--intent-text:var(--error-ink)] disabled:[--intent-bg:var(--fill-pressed)] disabled:[--intent-text-on-bg:var(--disabled)] data-disabled:[--intent-bg:var(--fill-pressed)] data-disabled:[--intent-text-on-bg:var(--disabled)]'
			} satisfies Record<TButtonIntent, string>,
			size: {
				// No height or padding, for a button that is only its text or icon in a line
				auto: 'h-auto gap-1',
				// AppKit's small, regular, large and extra large: 11/14 text at 20, 13/16 from 24, with an icon in a control's size
				small:
					"h-(--h-control-small) gap-1 px-2.5 text-xs [&_svg:not([class*='size-'])]:size-(--icon-xs) [&>svg:first-child]:-ml-0.5 [&>svg:last-child]:-mr-0.5",
				regular:
					"h-(--h-control-regular) gap-1.5 px-3 text-sm [&_svg:not([class*='size-'])]:size-(--icon-sm) [&>svg:first-child]:-ml-1 [&>svg:last-child]:-mr-1",
				large:
					"h-(--h-control-large) gap-1.5 px-3.5 text-sm [&_svg:not([class*='size-'])]:size-(--icon-sm) [&>svg:first-child]:-ml-1 [&>svg:last-child]:-mr-1",
				xl: "h-(--h-control-xl) gap-2 px-5 text-sm [&_svg:not([class*='size-'])]:size-(--icon-base) [&>svg:first-child]:-ml-1 [&>svg:last-child]:-mr-1"
			} satisfies Record<TButtonSize, string>,
			shape: {
				'default': '',
				'segment-start': 'rounded-r-none border-r-0',
				'segment-end': 'rounded-l-none'
			} satisfies Record<TButtonShape, string>
		},
		defaultVariants: { variant: 'solid', intent: 'neutral', size: 'regular', shape: 'default' }
	}
);

/**
 * A button with only an icon, ghost by default as macOS's toolbar items. Its label shows as the tooltip, with the
 * shortcut if it has one, and names it for screen readers. `small` is for an action inside a row, `regular` beside a
 * field, `large` in every top bar of the window. `shape="round"` is the circle of macOS 26's toolbars, without their
 * glass, an experiment on Settings › Components.
 */
export const IconButton: React.FC<TIconButtonProps> = (props) => {
	const {
		label,
		shortcut,
		variant = 'ghost',
		intent,
		size = 'regular',
		shape = 'square',
		className,
		...rest
	} = props;
	return (
		<Tooltip content={label} shortcut={shortcut}>
			<ButtonPrimitive
				data-slot="icon-button"
				render={renderPlainButton}
				aria-label={label}
				className={cn(
					buttonVariants({ variant, intent, size: 'auto' }),
					iconButtonVariants({ size, shape }),
					className
				)}
				{...rest}
			/>
		</Tooltip>
	);
};

export type TIconButtonProps = Omit<ButtonPrimitive.Props, 'aria-label'> &
	Pick<VariantProps<typeof buttonVariants>, 'variant' | 'intent'> &
	VariantProps<typeof iconButtonVariants> & {
		label: string;
		shortcut?: string;
	};

export const ICON_BUTTON_SIZES = ['small', 'regular', 'large', 'xl'] as const;
export const ICON_BUTTON_SHAPES = ['square', 'round'] as const;
export type TIconButtonSize = (typeof ICON_BUTTON_SIZES)[number];
export type TIconButtonShape = (typeof ICON_BUTTON_SHAPES)[number];

/*
 * A box per control size with its icon: 14 in a row's 20 and beside a field's 24, 18 in a top bar's 28 as macOS's
 * toolbar glyphs, and 18 in macOS 26's 36 circle; the stroke follows the icon, see `--icon-stroke`
 */
export const iconButtonVariants = cva('', {
	variants: {
		size: {
			small: "size-(--h-control-small) [&_svg:not([class*='size-'])]:size-(--icon-sm)",
			regular: "size-(--h-control-regular) [&_svg:not([class*='size-'])]:size-(--icon-sm)",
			large:
				"size-(--h-control-large) [--icon-stroke:var(--icon-stroke-row)] [&_svg:not([class*='size-'])]:size-(--icon-lg)",
			xl: "size-(--h-control-xl) [--icon-stroke:var(--icon-stroke-row)] [&_svg:not([class*='size-'])]:size-(--icon-lg)"
		} satisfies Record<TIconButtonSize, string>,
		shape: {
			square: '',
			// A circle with a resting plate: white on a hairline in light, a step lighter than the bar in dark
			round:
				'bg-base-100 hover:bg-surface-hover active:bg-surface-pressed shadow-plate dark:bg-fill-pressed dark:hover:bg-fill-selected dark:active:bg-control rounded-full dark:shadow-none'
		} satisfies Record<TIconButtonShape, string>
	},
	defaultVariants: { size: 'regular', shape: 'square' }
});

/**
 * macOS 26's capsule of toolbar items, without its glass: icon buttons of one size side by side on one rounded plate,
 * an experiment on Settings › Components beside the window's square bar buttons
 */
export const ToolbarCapsule: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return (
		<div
			role="group"
			data-slot="toolbar-capsule"
			className={cn(
				'bg-base-100 shadow-plate dark:bg-fill-pressed inline-flex h-(--h-control-xl) items-center rounded-full px-1 dark:shadow-none',
				'[&>[data-slot=icon-button]]:rounded-full',
				className
			)}
			{...rest}
		/>
	);
};
