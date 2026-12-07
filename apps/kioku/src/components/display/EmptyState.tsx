import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/**
 * Text that stands in for an empty list: plain in a list or panel, or `boxed` with a hairline where the
 * empty space needs an edge
 */
export const EmptyState: React.FC<TEmptyStateProps> = (props) => {
	const { variant, title, children, className } = props;
	return (
		<div data-slot="empty-state" className={cn(emptyStateVariants({ variant }), className)}>
			{variant === 'boxed' ? (
				<>
					<p className="text-base-content text-sm font-medium">{title}</p>
					{children != null ? <p className="text-subtle text-sm font-normal">{children}</p> : null}
				</>
			) : (
				title
			)}
		</div>
	);
};

export type TEmptyStateProps = VariantProps<typeof emptyStateVariants> & {
	title: React.ReactNode;
	/** A line below the title, for `boxed` */
	children?: React.ReactNode;
	className?: string;
};

// The looks, which Settings › Components shows each of
export const EMPTY_STATE_VARIANTS = ['list', 'panel', 'boxed'] as const;

const emptyStateVariants = cva('', {
	variants: {
		variant: {
			list: 'text-subtle px-2 py-3 text-sm font-normal',
			panel: 'text-subtle px-2 py-10 text-center text-sm',
			boxed:
				'border-base-content/11 flex flex-col items-center gap-0.5 rounded-(--radius-card) border-[0.5px] px-4 py-8 text-center'
		} satisfies Record<(typeof EMPTY_STATE_VARIANTS)[number], string>
	},
	defaultVariants: { variant: 'panel' }
});
