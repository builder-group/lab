import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/**
 * A key or shortcut, such as ⌘K, like Capy's: plain muted text in menus and the palette, a `chip` in tooltips and
 * sidebar rows, and `onFill` on a primary button
 */
export const Kbd: React.FC<TKbdProps> = (props) => {
	const { variant = 'default', className, ...rest } = props;
	return <kbd data-slot="kbd" className={cn(kbdVariants({ variant }), className)} {...rest} />;
};

export type TKbdProps = React.ComponentProps<'kbd'> & VariantProps<typeof kbdVariants>;

const kbdVariants = cva(
	'text-muted-foreground-1 pointer-events-none inline-flex shrink-0 items-center justify-center gap-0.5 font-sans text-xs font-normal whitespace-nowrap select-none',
	{
		variants: {
			variant: {
				default: '',
				chip: 'bg-secondary h-4 min-w-4 rounded-(--radius-kbd) px-1',
				onFill: 'h-4 min-w-4 rounded-(--radius-kbd) bg-current/15 px-1 text-current/80'
			}
		},
		defaultVariants: { variant: 'default' }
	}
);
