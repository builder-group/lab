import { Input as InputPrimitive } from '@base-ui/react/input';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { SearchIcon } from '../display/icons';
import type { TWithIsDisabled } from '../internal';
import { cn } from '../lib';

/**
 * A text field, macOS's: a 1px edge at the separator on the field's fill, with macOS's focus ring around it while it
 * has the caret, by click or by keys, at its place's field height, see "Sizes by place" in tokens.css: AppKit's
 * regular, 26 drawn, in a pane, a popup, a panel and a page, a bar's plates' 28 in a top bar, a row's 32 in the
 * sidebar. `filter` is a field whose typing filters a list, such as a popup's search: the same frame without the ring,
 * its focus implicit, as in Spotlight and Notion's menus. `ghost` shows its edge only under the pointer and with the
 * caret, for titles renamed in place; `blank` has none, for a field inside something that draws its own; `cell` is the
 * hover fill of a value edited in a list.
 */
export const Input: React.FC<TInputProps> = (props) => {
	const { variant, font, isDisabled, className, ...rest } = props;
	return (
		<InputPrimitive
			disabled={isDisabled}
			data-slot="input"
			className={cn(inputVariants({ variant, font }), className)}
			{...rest}
		/>
	);
};

export type TInputProps = TWithIsDisabled<Omit<InputPrimitive.Props, 'size'>> &
	VariantProps<typeof inputVariants>;

// The axes, which Settings › Components shows each of
export const INPUT_VARIANTS = ['default', 'filter', 'blank', 'ghost', 'cell'] as const;
export const INPUT_FONTS = ['sans', 'mono', 'numeric'] as const;
export type TInputVariant = (typeof INPUT_VARIANTS)[number];

/**
 * A field's frame, shared by `Input`, `Textarea`, `SearchField` and a searchable menu's field: macOS 27's rounded
 * field, measured, a white well with a hairline of the separator, not the stronger edge. `FIELD_FRAME` draws the focus
 * ring of a field that edits a value; `FILTER_FRAME` none, for a field that filters a list as it is typed in.
 */
export const FILTER_FRAME = 'bg-base-100 border-separator border';
export const FIELD_FRAME = cn(FILTER_FRAME, 'focus:outline-field');

export const inputVariants = cva(
	'text-base-content placeholder:text-faint aria-invalid:border-error disabled:text-disabled disabled:placeholder:text-disabled h-(--field-h) w-full min-w-0 rounded px-2 text-sm font-normal outline-none',
	{
		variants: {
			variant: {
				default: FIELD_FRAME,
				filter: FILTER_FRAME,
				blank: 'border-0 bg-transparent',
				ghost:
					'duration-fast hover:border-separator hover:bg-base-100 focus:border-separator focus:bg-base-100 focus:outline-field placeholder:text-base-content [field-sizing:content] w-auto border border-transparent bg-transparent font-medium text-ellipsis transition-[border-color,background-color]',
				cell: 'hover:bg-fill-hover focus:bg-fill-hover bg-transparent transition-colors'
			} satisfies Record<TInputVariant, string>,
			font: {
				sans: '',
				mono: 'font-mono text-xs',
				numeric: 'tabular-nums'
			} satisfies Record<(typeof INPUT_FONTS)[number], string>
		},
		defaultVariants: { variant: 'default', font: 'sans' }
	}
);

/** A field with an icon at its start, 14px and faint */
export const InputGroup: React.FC<TInputGroupProps> = (props) => {
	const { icon, className, ...rest } = props;
	return (
		<div className="relative inline-flex w-full">
			<span className="text-faint pointer-events-none absolute top-1/2 left-2 flex -translate-y-1/2 [&_svg]:size-(--icon-sm)">
				{icon}
			</span>
			<Input className={cn('pl-7', className)} {...rest} />
		</div>
	);
};

export type TInputGroupProps = TInputProps & { icon: React.ReactNode };

/**
 * A search field that filters a list as it is typed in, such as Trash's or find in page's: the one filter field of every
 * popup, a menu's and a picker's search alike, the regular field's frame and corner with a secondary placeholder and no
 * ring, Notion's, rather than macOS's capsule, which the window's own search buttons keep, `SearchFieldButton`. Its
 * placeholder says what it searches, so it needs no magnifying glass. Its props are the field's.
 */
export const SearchField: React.FC<TSearchFieldProps> = (props) => {
	const { className, ...rest } = props;
	return (
		<Input
			data-slot="search-field"
			type="search"
			variant="filter"
			className={cn('[&::-webkit-search-cancel-button]:hidden', className)}
			{...rest}
		/>
	);
};

export type TSearchFieldProps = Omit<TInputProps, 'variant'>;

/**
 * A button in a search field's shape, which opens a search elsewhere, such as the sidebar's that opens ⌘K: the
 * capsule, the magnifying glass, what it searches in the placeholder's tone, and `trailing` at its end, such as its
 * shortcut
 */
export const SearchFieldButton: React.FC<TSearchFieldButtonProps> = (props) => {
	const { trailing, isDisabled, className, children, ...rest } = props;
	return (
		<button
			type="button"
			disabled={isDisabled}
			data-slot="search-field-button"
			className={cn(
				FIELD_FRAME,
				'text-faint hover:text-muted focus-visible:outline-ring flex h-(--field-h) w-full min-w-0 shrink-0 items-center gap-1.5 rounded-full px-2 text-left text-sm transition-colors duration-100 outline-none select-none',
				className
			)}
			{...rest}
		>
			<SearchIcon className="size-(--icon-sm) shrink-0" />
			<span className="min-w-0 flex-1 truncate">{children}</span>
			{trailing}
		</button>
	);
};

export type TSearchFieldButtonProps = TWithIsDisabled<React.ComponentProps<'button'>> & {
	trailing?: React.ReactNode;
};

/** A multi-line field, growing with its text from one control height */
export const Textarea: React.FC<TTextareaProps> = (props) => {
	const { variant = 'default', isDisabled, className, ...rest } = props;
	return (
		<textarea
			disabled={isDisabled}
			data-slot="textarea"
			className={cn(
				'text-base-content placeholder:text-faint aria-invalid:border-error disabled:text-disabled w-full min-w-0 resize-none outline-none',
				variant === 'default'
					? cn(
							FIELD_FRAME,
							'[field-sizing:content] min-h-(--field-h) rounded px-2 py-1 text-sm font-normal'
						)
					: '[field-sizing:content] border-0 bg-transparent p-0 text-sm font-normal',
				className
			)}
			{...rest}
		/>
	);
};

export type TTextareaProps = TWithIsDisabled<React.ComponentProps<'textarea'>> & {
	variant?: 'default' | 'blank';
};
