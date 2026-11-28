import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/**
 * Text that stands in for an empty list, like Capy's: plain in a list or panel, or `boxed` with a hairline where the
 * empty space needs an edge
 */
export const EmptyState: React.FC<TEmptyStateProps> = (props) => {
	const { variant, title, children, className } = props;
	return (
		<div data-slot="empty-state" className={cn(emptyStateVariants({ variant }), className)}>
			{variant === 'boxed' ? (
				<>
					<p className="text-foreground text-sm font-medium">{title}</p>
					{children != null ? (
						<p className="text-muted-foreground-2 text-xs font-normal">{children}</p>
					) : null}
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

const emptyStateVariants = cva('', {
	variants: {
		variant: {
			list: 'text-muted-foreground-2 px-2 py-3 text-sm font-normal',
			panel: 'text-muted-foreground-2 px-2 py-10 text-center text-sm',
			boxed:
				'border-border-2 flex flex-col items-center gap-1 rounded-(--radius-card) border-[0.5px] px-4 py-8 text-center'
		}
	},
	defaultVariants: { variant: 'panel' }
});
