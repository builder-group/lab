import React from 'react';
import { cn } from '../lib';

/**
 * The bar at the top of a pane, one for every pane: a tab's page, Settings, a review, the side peek, the center peek
 * and the page panel. It is a bar, `density-bar`, so what it holds is a toolbar's: macOS's large controls with 18px
 * icons on glass-off plates, alone or grouped in a `ToolbarCapsule`, a labeled button with the same icon, without a
 * size of their own. Its first and last plates sit as far from its ends as from its top and bottom, 6px; a bar that
 * starts with text sets its own `pl-4`. Empty space in it drags the window, so controls go in `leading`, `children` and `trailing`, with
 * drag space between them; a bar inside a dialog, such as the center peek's, sets `isDragRegion`
 * off.
 */
export const WindowHeader: React.FC<TWindowHeaderProps> = (props) => {
	const { leading, children, trailing, isDragRegion = true, className } = props;
	const drag = isDragRegion ? { 'data-tauri-drag-region': '' } : {};
	return (
		<header
			data-slot="window-header"
			{...drag}
			className={cn(
				'density-bar flex h-(--h-pane-header) shrink-0 items-center gap-1 px-1.5 select-none',
				className
			)}
		>
			{leading}
			{/* The middle takes the space the trailing controls leave and gives way first, so nothing overlaps them */}
			<div
				{...drag}
				className={cn('flex h-full min-w-0 flex-1 items-center', trailing != null && 'pr-4')}
			>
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
	/** Whether empty space in it drags the window; off inside a dialog */
	isDragRegion?: boolean;
	className?: string;
}
