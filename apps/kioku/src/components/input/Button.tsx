import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { renderPlainButton, type TWithIsDisabled } from '../internal';
import { cn } from '../lib';
import { Tooltip } from '../overlay/Tooltip';

/**
 * A button, macOS's push button and its relatives: a variant for the look, an intent for the color role, and the size
 * of where it sits, see "Sizes by place" in tokens.css: 28 in a top bar, the row's height in the sidebar, 20 inside a
 * row, 24 elsewhere. `size` sets another of AppKit's sizes for a different role only, such as `xl` for the one action
 * of an empty window, or `auto` for a button that is only its content inside text, a row or a chip. `default` is the
 * push button, `ghost` a borderless toolbar or row action, `default` with `intent="primary"` the one default action
 * of a surface. `isCurrent` marks the current one of a group, such as an open panel's button, as `data-current`. A
 * click doesn't take focus, see `renderPlainButton`.
 */
export const Button: React.FC<TButtonProps> = (props) => {
	const { variant, intent, size, isCurrent = false, isDisabled, className, ...rest } = props;
	return (
		<ButtonPrimitive
			data-slot="button"
			data-current={isCurrent ? '' : undefined}
			disabled={isDisabled}
			render={renderPlainButton}
			className={cn(buttonVariants({ variant, intent, size }), className)}
			{...rest}
		/>
	);
};

export type TButtonProps = TWithIsDisabled<ButtonPrimitive.Props> &
	Omit<VariantProps<typeof buttonVariants>, 'size'> & {
		/** Another size than the place's, for a different role */
		size?: TButtonSize;
		/** The current one of its group, such as an open panel's button */
		isCurrent?: boolean;
	};

// The axes, which Settings › Components shows each of
export const BUTTON_VARIANTS = ['default', 'soft', 'ghost', 'outline', 'link', 'bare'] as const;
export const BUTTON_INTENTS = ['neutral', 'primary', 'error'] as const;
export const BUTTON_SIZES = ['auto', 'small', 'regular', 'large', 'xl'] as const;
export type TButtonVariant = (typeof BUTTON_VARIANTS)[number];
export type TButtonIntent = (typeof BUTTON_INTENTS)[number];
export type TButtonSize = (typeof BUTTON_SIZES)[number];

/*
 * A control sized by its place: its height, label, padding, the icon beside its label and the gap between them, each
 * from the place's control size, never a call site's, and an icon at its edge pulled into the padding, so the label
 * sits where a label alone would. A label is often a bare text node, which `:last-child` doesn't see, so a lone leading
 * icon is the last element too: only a trailing icon after something else pulls into the right padding, or a leading
 * one would eat into the gap.
 */
const PLACED =
	"h-(--control-h) gap-(--control-gap) px-(--control-px) text-(length:--control-text) leading-(--control-leading) [--icon-stroke:var(--control-icon-stroke)] [&_svg:not([class*='size-'])]:size-(--control-icon) [&>svg:first-child]:-ml-(--control-pull) [&>svg:last-child:not(:first-child)]:-mr-(--control-pull)";

/*
 * The states, one token each: `fill-hover` under the pointer, `fill-pressed` while pressed or while the button's popup
 * shows, `fill-selected` for the current one. A default button darkens by the same fills over its own. Disabled keeps the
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
				// macOS 27's push button without glass: a flat fill, no border or shadow, the label's color on it
				default: [
					'bg-[var(--intent-bg,var(--fill-control))] text-[var(--intent-text-on-bg,var(--base-content))]',
					'hover:bg-[image:linear-gradient(var(--fill-subtle),var(--fill-subtle))] active:bg-[image:linear-gradient(var(--fill-hover),var(--fill-hover))] data-popup-open:bg-[image:linear-gradient(var(--fill-hover),var(--fill-hover))]',
					'disabled:bg-fill-subtle data-disabled:bg-fill-subtle'
				],
				// A filled button without a plate, such as a chip that adds
				soft: 'bg-[var(--intent-soft,var(--fill-hover))] text-[var(--intent-text,var(--base-content))] hover:bg-[var(--intent-soft-hover,var(--fill-pressed))] active:bg-[var(--intent-soft-hover,var(--fill-selected))] data-popup-open:bg-[var(--intent-soft-hover,var(--fill-selected))]',
				// macOS's toolbar item: no bezel, a fill only under the pointer, while pressed and when selected; at rest in its
				// place's glyph color, see the glyph recipes in tokens.css
				ghost:
					'hover:bg-fill-hover active:bg-fill-pressed data-popup-open:bg-fill-pressed data-current:bg-fill-selected bg-transparent text-[var(--intent-text,var(--control-glyph-color))] hover:text-[var(--intent-text,var(--base-content))] data-current:text-[var(--intent-text,var(--base-content))] data-popup-open:text-[var(--intent-text,var(--base-content))]',
				outline:
					'hover:bg-fill-hover active:bg-fill-pressed data-popup-open:bg-fill-pressed border-separator-strong bg-transparent text-[var(--intent-text,var(--base-content))]',
				link: 'bg-transparent text-[var(--intent-text,var(--link))] underline-offset-2 hover:underline',
				// Only its content, inside a row or a chip: color alone for its states
				bare: 'bg-transparent text-[var(--intent-text,var(--muted))] hover:text-[var(--intent-text,var(--base-content))] active:text-[var(--intent-text,var(--base-content))] data-current:text-[var(--intent-text,var(--base-content))] data-popup-open:text-[var(--intent-text,var(--base-content))]'
			} satisfies Record<TButtonVariant, string | string[]>,
			intent: {
				neutral: '',
				// The accent: a filled default button, and as text on a ghost, soft or link one
				primary:
					'[--intent-bg:var(--primary)] [--intent-soft-hover:color-mix(in_oklab,var(--primary)_18%,transparent)] [--intent-soft:color-mix(in_oklab,var(--primary)_12%,transparent)] [--intent-text-on-bg:var(--primary-content)] [--intent-text:var(--primary-ink)] disabled:[--intent-bg:var(--fill-subtle)] disabled:[--intent-text-on-bg:var(--disabled)] data-disabled:[--intent-bg:var(--fill-subtle)] data-disabled:[--intent-text-on-bg:var(--disabled)]',
				// What can't be undone: red as the fill of a default one and as the text of the others
				error:
					'[--intent-bg:var(--error)] [--intent-soft-hover:color-mix(in_oklab,var(--error)_26%,transparent)] [--intent-soft:color-mix(in_oklab,var(--error)_18%,transparent)] [--intent-text-on-bg:var(--error-content)] [--intent-text:var(--error-ink)] disabled:[--intent-bg:var(--fill-subtle)] disabled:[--intent-text-on-bg:var(--disabled)] data-disabled:[--intent-bg:var(--fill-subtle)] data-disabled:[--intent-text-on-bg:var(--disabled)]'
			} satisfies Record<TButtonIntent, string>,
			size: {
				// The place's size, see "Sizes by place" in tokens.css
				place: PLACED,
				// No height or padding, for a button that is only its text or icon in a line; its icon's gap is the place's
				auto: 'h-auto gap-(--control-gap)',
				// AppKit's small, regular, large and extra large, for a role other than the place's
				small: `${PLACED} control-small`,
				regular: `${PLACED} control-regular`,
				large: `${PLACED} control-large`,
				xl: `${PLACED} control-xl`
			} satisfies Record<TButtonSize | 'place', string>
		},
		defaultVariants: { variant: 'default', intent: 'neutral', size: 'place' }
	}
);

/**
 * A button with only an icon, ghost by default. Its label shows as the tooltip, with the shortcut if it has one, and
 * names it for screen readers. It is a square of its place's control height with its place's glyph recipe, the glyph's
 * size, stroke and color as one, see the glyph recipes in tokens.css: a row action's in a row, a popup, a pane or
 * content, a bar glyph in every top bar of the window, a content tool's in a `Toolbar`. `size` sets another for a
 * different role. A `default` one without an intent keeps its recipe's color on its plate, so a ⋯ over a card's preview
 * reads as quiet as one beside a row. `shape="round"` is a lone top-bar button on its own plate, macOS 27's toolbar item with glass off;
 * buttons that belong together share a `ToolbarCapsule` instead.
 */
export const IconButton: React.FC<TIconButtonProps> = (props) => {
	const {
		label,
		shortcut,
		variant = 'ghost',
		intent,
		size,
		shape = 'square',
		isCurrent = false,
		isDisabled,
		className,
		...rest
	} = props;
	return (
		<Tooltip content={label} shortcut={shortcut}>
			<ButtonPrimitive
				data-slot="icon-button"
				data-current={isCurrent ? '' : undefined}
				disabled={isDisabled}
				render={renderPlainButton}
				aria-label={label}
				className={cn(
					buttonVariants({ variant, intent, size: 'auto' }),
					iconButtonVariants({ size, shape }),
					variant === 'default' &&
						(intent == null || intent === 'neutral') &&
						'[--intent-text-on-bg:var(--control-glyph-color)]',
					className
				)}
				{...rest}
			/>
		</Tooltip>
	);
};

export type TIconButtonProps = TWithIsDisabled<Omit<ButtonPrimitive.Props, 'aria-label'>> &
	Pick<VariantProps<typeof buttonVariants>, 'variant' | 'intent'> &
	VariantProps<typeof iconButtonVariants> & {
		label: string;
		/** The current one of its group, such as an open panel's button or an applied mark */
		isCurrent?: boolean;
		shortcut?: string;
	};

export const ICON_BUTTON_SIZES = ['small', 'regular', 'large'] as const;
export const ICON_BUTTON_SHAPES = ['square', 'round'] as const;
export type TIconButtonSize = (typeof ICON_BUTTON_SIZES)[number];
export type TIconButtonShape = (typeof ICON_BUTTON_SHAPES)[number];

/*
 * The plate of a top bar's button or capsule, macOS 27's toolbar item with glass off: white in light, a step lighter
 * than the bar in dark, on macOS's 1px outline
 */
const BAR_PLATE = 'bg-base-100 shadow-bar-plate dark:bg-fill-pressed';

/*
 * A square of the place's control height with the place's glyph recipe; its glyph rule outranks a row's rule for its
 * own icon, so a button inside a row draws its recipe's glyph rather than the row's icon
 */
export const iconButtonVariants = cva(
	"size-(--control-h) [--icon-stroke:var(--control-glyph-stroke)] [&&_svg:not([class*='size-'])]:size-(--control-glyph)",
	{
		variants: {
			size: {
				small: 'control-small',
				regular: 'control-regular',
				large: 'control-large'
			} satisfies Record<TIconButtonSize, string>,
			shape: {
				square: '',
				/*
				 * A circle on the bar's plate. macOS's has no hover; Kioku's lays the hover and pressed fills over the plate, as
				 * every Kioku button answers the pointer.
				 */
				round: `${BAR_PLATE} hover:bg-surface-hover active:bg-surface-pressed dark:hover:bg-fill-selected dark:active:bg-control rounded-full`
			} satisfies Record<TIconButtonShape, string>
		},
		defaultVariants: { shape: 'square' }
	}
);

/**
 * A top bar's group of buttons that belong together on one plate, macOS 27's toolbar capsule with glass off, such as
 * back and forward: the bar's buttons side by side, the trigger of a popup too, so its plate lines up with the tabs
 * and the lone round buttons beside it. Each button draws its hover, pressed and selected fills as a capsule inset in
 * the capsule's, `group-plate`, as macOS 27's grouped items, rather than out to the capsule's edge.
 */
export const ToolbarCapsule: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return (
		<div
			role="group"
			data-slot="toolbar-capsule"
			className={cn(
				BAR_PLATE,
				'[&>button]:group-plate inline-flex h-(--control-h) items-center rounded-full [&>button]:rounded-full',
				className
			)}
			{...rest}
		/>
	);
};
