import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/** The centered column a page or database sits in, with Capy's 48px page padding */
export const PageFrame: React.FC<TPageFrameProps> = (props) => {
	const { width = 'page', className, children } = props;
	return <div className={cn(pageFrameVariants({ width }), className)}>{children}</div>;
};

export interface TPageFrameProps extends VariantProps<typeof pageFrameVariants> {
	className?: string;
	children: React.ReactNode;
}

const pageFrameVariants = cva('mx-auto w-full px-12 pt-12 pb-24', {
	variants: {
		width: {
			// About 70 characters of body text per line
			page: 'max-w-[804px]',
			// Tables need the room
			wide: 'max-w-[1096px]'
		}
	},
	defaultVariants: { width: 'page' }
});

/**
 * Lets wide content, such as a database's table, run from the page column's left edge to the panel's right
 * padding, so database titles start where page titles do. The scroll area around the frame is the size container.
 */
export const PAGE_BLEED_RIGHT = 'mr-[min(0px,calc((804px_-_100cqw)/2))]';

/** Typography of a page or database title, for a heading or the input that renames it: Notion's 40px bold */
export const PAGE_TITLE =
	'text-foreground placeholder:text-muted-foreground-3 w-full bg-transparent text-[40px] leading-[1.2] font-bold tracking-[-0.02em] outline-none';
