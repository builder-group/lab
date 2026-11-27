import React from 'react';
import { hasTrafficLights } from '@/environment';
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
			{children}
			<div data-tauri-drag-region className="h-full min-w-4 flex-1" />
			{trailing}
		</header>
	);
};

export interface TWindowHeaderProps {
	leading?: React.ReactNode;
	children?: React.ReactNode;
	trailing?: React.ReactNode;
	className?: string;
}

/** Room for the macOS traffic lights, measured from the window's left edge. Nothing in a browser. */
export const TrafficLightInset: React.FC<{ className?: string }> = (props) => {
	const { className } = props;
	if (!hasTrafficLights) {
		return null;
	}
	return <div data-tauri-drag-region className={cn('h-full w-[68px] shrink-0', className)} />;
};
