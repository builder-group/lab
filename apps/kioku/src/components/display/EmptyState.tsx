import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '../lib';
import { Spinner } from './Spinner';

/**
 * Text that stands in for an empty list: plain in a panel, the default, or a list, `pane` for a whole pane with nothing
 * to show, centered both ways in it at a readable width, as native apps and Notion center an empty pane's message, or
 * `boxed` with a hairline where the empty space needs an edge. While the list loads, `isLoading` shows a spinner in the
 * same place, after a moment, so a quick load shows nothing, as macOS's progress indicators wait.
 */
export const EmptyState: React.FC<TEmptyStateProps> = (props) => {
	const { variant, title, children, isLoading = false, className } = props;
	const isSlow = useIsSlow(isLoading);
	if (isLoading) {
		return isSlow ? (
			<div data-slot="empty-state" className={cn(emptyStateVariants({ variant }), className)}>
				<Spinner />
			</div>
		) : null;
	}
	return (
		<div data-slot="empty-state" className={cn(emptyStateVariants({ variant }), className)}>
			{variant === 'boxed' ? (
				<>
					<p className="text-base-content text-sm font-medium">{title}</p>
					{children != null ? <p className="text-subtle text-sm font-normal">{children}</p> : null}
				</>
			) : variant === 'pane' ? (
				<p className="max-w-(--w-empty-state)">{title}</p>
			) : (
				title
			)}
		</div>
	);
};

export type TEmptyStateProps = VariantProps<typeof emptyStateVariants> & {
	/** A line below the title, for `boxed` */
	children?: React.ReactNode;
	className?: string;
} & ({ title: React.ReactNode; isLoading?: false } | { title?: never; isLoading: true });

// Whether a first load has lasted long enough to show, so a quick one never flashes a spinner; a later load shows at once
function useIsSlow(isLoading: boolean): boolean {
	const [isSlow, setIsSlow] = React.useState(false);
	React.useEffect(() => {
		if (!isLoading) {
			return;
		}
		const timer = window.setTimeout(() => setIsSlow(true), 150);
		return () => window.clearTimeout(timer);
	}, [isLoading]);
	return isLoading && isSlow;
}

// The looks, which Settings › Components shows each of
export const EMPTY_STATE_VARIANTS = ['default', 'list', 'pane', 'boxed'] as const;

const emptyStateVariants = cva('', {
	variants: {
		variant: {
			list: 'text-subtle px-2 py-3 text-sm font-normal',
			default: 'text-subtle px-2 py-10 text-center text-sm',
			// The pane's whole room, its message in the middle; the column's width keeps a short line on one line
			pane: 'text-subtle flex min-h-0 flex-1 items-center justify-center px-6 py-10 text-center text-sm text-balance',
			boxed:
				'border-separator flex flex-col items-center gap-0.5 rounded-(--radius-card) border-[0.5px] px-4 py-8 text-center'
		} satisfies Record<(typeof EMPTY_STATE_VARIANTS)[number], string>
	},
	defaultVariants: { variant: 'default' }
});
