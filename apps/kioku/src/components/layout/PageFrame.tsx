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

/** Typography of a page or database title, for a heading or the input that renames it */
export const PAGE_TITLE =
	'text-fg placeholder:text-muted-3 w-full bg-transparent text-2xl font-semibold outline-none';
