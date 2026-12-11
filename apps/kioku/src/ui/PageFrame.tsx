import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/components';

/** The centered column a page or database sits in, with 48px of page padding */
export const PageFrame: React.FC<TPageFrameProps> = (props) => {
	const { width = 'page', className, children } = props;
	return <div className={cn(pageFrameVariants({ width }), className)}>{children}</div>;
};

export interface TPageFrameProps extends VariantProps<typeof pageFrameVariants> {
	className?: string;
	children: React.ReactNode;
}

// The widths, which Settings › Components shows each of
export const PAGE_FRAME_WIDTHS = ['page', 'wide', 'full'] as const;

const pageFrameVariants = cva('density-page mx-auto w-full px-12 pt-12 pb-24', {
	variants: {
		width: {
			// About 70 characters of body text per line
			page: 'max-w-(--w-page-column)',
			// Tables need the room
			wide: 'max-w-(--w-page-wide)',
			/*
			 * The whole panel with even padding, like Notion's full-width database pages: 96px, down to 48px on a
			 * narrow panel. The page's layout around the frame is the size container.
			 */
			full: 'px-[clamp(48px,8cqw,96px)]'
		} satisfies Record<(typeof PAGE_FRAME_WIDTHS)[number], string>
	},
	defaultVariants: { width: 'page' }
});

/** Typography of a page or database title, for a heading or the input that renames it: Notion's 40px bold */
export const PAGE_TITLE =
	'text-base-content placeholder:text-base-content/20 w-full bg-transparent text-(length:--content-title) leading-[1.2] font-bold tracking-[-0.02em] text-ellipsis outline-none';
