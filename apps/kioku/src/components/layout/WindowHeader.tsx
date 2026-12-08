import React from 'react';
import { cn } from '../lib';

/**
 * The bar at the top of a pane, one for every pane: a tab's page, Settings, a review, the side peek, the center peek
 * and the page panel. Its buttons are a toolbar's, macOS's large controls with 18px icons on
 * glass-off plates, alone or grouped in a `ToolbarCapsule`, and a labeled button in it takes the same icon. Empty space in it drags the window, so controls go in `leading`, `children` and
 * `trailing`, with drag space between them; a bar inside a dialog, such as the center peek's, sets `isDragRegion`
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
				'flex h-(--h-pane-header) shrink-0 items-center gap-1 select-none',
				"[&_[data-slot=button]]:[--icon-stroke:var(--icon-stroke-row)] [&_[data-slot=button]_svg:not([class*='size-'])]:size-(--icon-bar)",
				className
			)}
		>
			{leading}
			{/* The middle takes the space the trailing controls leave and gives way first, so nothing overlaps them */}
			<div {...drag} className="flex h-full min-w-0 flex-1 items-center pr-4">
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
