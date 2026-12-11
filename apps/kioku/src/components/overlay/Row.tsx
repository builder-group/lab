import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva } from 'class-variance-authority';
import React from 'react';
import { CheckIcon, ChevronRightIcon } from '../display/icons';
import { cn } from '../lib';

/**
 * The one row of every floating list: a menu's, a context menu's, a popover's, a picker's, a select's and a list whose
 * focus stays in a search or the editor. `MenuItem`, `PopoverItem`, `ListRow` and a `Select`'s items are this row on
 * their own Base UI part or element, through `render`, so every list looks, highlights and sizes alike.
 *
 * A row is a label with a leading icon in a muted tone, then what sits at its end, `RowTrailing`: a shortcut, a value,
 * a check for the chosen one or a submenu's `›`. Rows abut, as AppKit's, and the highlighted one, by the pointer or
 * the keys alike, takes the hover fill with its own colors, see `list-row`. Its size is its place's, see "Sizes by
 * place" in tokens.css: AppKit's 24 with 16px icons in every popup, the `/` menu's too, with a search field or without;
 * what it holds, such as an option's ⋯, is a row's small control. `intent="error"` is a row that destroys, its text red
 * on the same gray highlight. `isChecked` puts a check at its end for the current choice.
 */
export const Row: React.FC<TRowProps> = (props) => {
	const { intent = 'neutral', isChecked = false, render, className, children, ...rest } = props;
	return useRender({
		defaultTagName: 'div',
		render,
		props: mergeProps<'div'>(
			{
				'data-slot': 'row',
				'data-intent': intent,
				'className': cn(rowVariants({ intent }), isChecked && 'pr-7', className),
				'children': (
					<>
						{children}
						{isChecked ? <RowCheck className="absolute right-2" /> : null}
					</>
				)
			} as React.ComponentProps<'div'>,
			rest
		)
	});
};

export type TRowProps = useRender.ComponentProps<'div'> & {
	intent?: TRowIntent;
	/** The current choice, such as a filter's chosen value */
	isChecked?: boolean;
};

// The axis, which Settings › Components shows each of
export const ROW_INTENTS = ['neutral', 'error'] as const;
export type TRowIntent = (typeof ROW_INTENTS)[number];

/*
 * The row's classes, for the few rows a Base UI part draws without a wrapper of the library's, such as a combobox's
 * item. Disabled draws the label and its icons at the disabled text color, as AppKit's menus do.
 */
export const rowVariants = cva(
	[
		'list-row text-base-content relative flex w-full min-w-0 shrink-0 items-center rounded-(--radius-row) px-2 text-left text-sm font-normal outline-none select-none',
		// An icon is muted unless it has a color of its own: a class that starts with `text-`, not Lucide's name for an icon,
		// such as `lucide-text-wrap`
		// Its place's row, and what it holds, such as an option's ⋯, a row's small control
		"control-small h-(--row-h) gap-(--row-gap) [--icon-stroke:var(--icon-stroke-row)] [&_svg:not([class*='size-'])]:size-(--row-icon)",
		'disabled:pointer-events-none data-disabled:pointer-events-none',
		'data-disabled:text-disabled data-disabled:[--base-content:var(--disabled)] data-disabled:[--faint:var(--disabled)] data-disabled:[--muted:var(--disabled)]',
		'disabled:text-disabled disabled:[--base-content:var(--disabled)] disabled:[--faint:var(--disabled)] disabled:[--muted:var(--disabled)]',
		"[&>svg:not([class^='text-'],[class*='_text-'])]:text-muted [&_svg]:pointer-events-none [&_svg]:shrink-0"
	],
	{
		variants: {
			intent: {
				neutral: '',
				error: 'text-error-ink [&_svg]:text-error-ink!'
			} satisfies Record<TRowIntent, string>
		},
		defaultVariants: { intent: 'neutral' }
	}
);

/**
 * The end of a row: a shortcut, a value such as "Default", a check or a submenu's `›`, in the secondary tone. Marks in
 * it keep a control's stroke at their 12px.
 */
export const RowTrailing: React.FC<React.ComponentProps<'span'>> = (props) => {
	const { className, ...rest } = props;
	return <span data-slot="row-trailing" className={cn(ROW_TRAILING, className)} {...rest} />;
};

export const ROW_TRAILING =
	'text-muted ml-auto flex shrink-0 items-center gap-1.5 text-sm font-normal [--icon-stroke:var(--icon-stroke-control)]';

/** The check of a row's current choice, a 12px mark in the label's color, at the row's end as Notion's */
export const RowCheck: React.FC<{ className?: string }> = (props) => (
	<CheckIcon
		aria-hidden
		className={cn(
			'text-base-content size-(--icon-xs) [--icon-stroke:var(--icon-stroke-check)]',
			props.className
		)}
	/>
);

/**
 * The end of a row that leads to more choices, a submenu's or a panel's page: the current choice, then `›` in the
 * secondary tone, so every such row reads alike
 */
export const SubmenuTrailing: React.FC<{ value?: React.ReactNode }> = (props) => (
	<RowTrailing>
		{props.value != null && props.value !== '' ? (
			<span className="max-w-32 truncate">{props.value}</span>
		) : null}
		<ChevronRightIcon className="text-faint size-icon-xs" />
	</RowTrailing>
);

// MARK: - Submenus

/*
 * Where every submenu sits, `MenuSubContent`'s, `PopoverSubContent`'s and `ListSubmenu`'s: a gap outside the menu's
 * edge, its first row level with its row. A Base UI submenu is placed from its row, which sits the menu's inset,
 * `--menu-inset`, inside the menu's edge, so its offsets count the inset in.
 */
const MENU_INSET = 5;
export const SUBMENU_GAP = 4;
export const SUBMENU_OFFSET = { side: MENU_INSET + SUBMENU_GAP, align: -MENU_INSET } as const;

/**
 * How long the pointer rests on a row before its submenu opens, and on another row before an open one closes; a
 * pointer still heading for the open submenu waits longer, see `useSubmenuAim`
 */
export const SUBMENU_DELAY = { open: 120, close: 250 } as const;
