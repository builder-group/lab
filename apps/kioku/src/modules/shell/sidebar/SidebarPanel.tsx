import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { ResizeRail } from '@/components';
import { cn } from '@/lib';
import { SIDEBAR_WIDTH, type SidebarFrameCx } from './SidebarFrameCx';

/**
 * The sidebar's column, the same on every screen, Home, Kioku settings and a workspace's: as wide as the person left
 * it, sliding closed and open with the top bar's toggle, and resized on its edge. Its content is the screen's, laid out
 * as one: Notion's search on top, the screen's rows, and a foot of its own where it has one.
 */
export const SidebarPanel: React.FC<TSidebarPanelProps> = (props) => {
	const { frame, children } = props;
	const isOpen = useFeatureState(frame.$isOpen);
	const width = useFeatureState(frame.$width);
	const isResizing = useFeatureState(frame.$isResizing);
	return (
		<nav
			aria-label="Sidebar"
			aria-hidden={!isOpen}
			inert={!isOpen}
			style={{ width: isOpen ? width : 0 }}
			// Clipped rather than hidden, so scrolling a row into view never shifts the whole sidebar
			className={cn(
				'density-sidebar relative shrink-0 overflow-clip',
				!isResizing && 'ease-out-quint transition-[width] motion-reduce:transition-none',
				isOpen ? 'duration-base' : 'duration-fast'
			)}
		>
			{/* The content fades and slides as the sidebar closes, and back in a moment after it opens */}
			<div
				style={{ width }}
				className={cn(
					'ease-out-quint flex h-full flex-col transition-[opacity,translate] motion-reduce:translate-x-0 motion-reduce:transition-opacity',
					isOpen
						? 'duration-base translate-x-0 opacity-100 delay-[40ms]'
						: '-translate-x-4 opacity-0 delay-0 duration-[120ms]'
				)}
			>
				{children}
			</div>
			{isOpen ? (
				<ResizeRail
					label="Resize sidebar"
					size={width}
					min={SIDEBAR_WIDTH.min}
					max={SIDEBAR_WIDTH.max}
					onResize={(next) => frame.resize(next)}
					onResizeEnd={() => frame.saveWidth()}
					// The sidebar clips what runs past its edge, so the band and its line sit just inside it
					className="right-0 w-2 after:right-0 after:left-auto after:translate-x-0"
				/>
			) : null}
		</nav>
	);
};

interface TSidebarPanelProps {
	frame: SidebarFrameCx;
	children: React.ReactNode;
}

/**
 * The main area beside the sidebar, which holds the screen's card, with the window's margin where the sidebar is closed
 */
export const SidebarMain: React.FC<TSidebarMainProps> = (props) => {
	const { frame, as: Element = 'main', children } = props;
	const isOpen = useFeatureState(frame.$isOpen);
	return (
		<Element className={cn('isolate flex min-w-0 flex-1 pr-2 pb-2', !isOpen && 'pl-2')}>
			{children}
		</Element>
	);
};

interface TSidebarMainProps {
	frame: SidebarFrameCx;
	/** `div` where the screen's card holds a `main` of its own, as a settings page does */
	as?: 'main' | 'div';
	children: React.ReactNode;
}
