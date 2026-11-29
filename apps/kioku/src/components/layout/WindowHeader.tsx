import React from 'react';
import { cn } from '@/lib';

/**
 * The 44px bar at the top of a pane. Empty space in it drags the window, so controls go in `leading`, `children`
 * and `trailing`, with drag space between them.
 */
export const WindowHeader: React.FC<TWindowHeaderProps> = (props) => {
	const { leading, children, trailing, className } = props;
	return (
		<header
			data-tauri-drag-region
			className={cn('flex h-11 shrink-0 items-center gap-1 select-none', className)}
		>
			{leading}
			{/* The middle takes the space the trailing controls leave and gives way first, so nothing overlaps them */}
			<div data-tauri-drag-region className="flex h-full min-w-0 flex-1 items-center pr-4">
				{children}
			</div>
			{trailing != null ? <div className="flex shrink-0 items-center">{trailing}</div> : null}
		</header>
	);
};

export interface TWindowHeaderProps {
	leading?: React.ReactNode;
	children?: React.ReactNode;
	trailing?: React.ReactNode;
	className?: string;
}
