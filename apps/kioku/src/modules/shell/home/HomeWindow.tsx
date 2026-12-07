import React from 'react';
import { ArrowLeftIcon, HouseIcon, IconButton } from '@/components';
import { hasTrafficLights } from '@/environment';
import { cn } from '@/lib';
import { Home, type THomeActions } from './Home';

/** The house at the start of the workspace's tab strip, Figma's before its file tabs, which goes to Home */
export const HomeButton: React.FC<{ onClick: () => void }> = (props) => {
	const { onClick } = props;
	return (
		<IconButton label="Home" size="bar" className="mr-1.5 shrink-0" onClick={onClick}>
			<HouseIcon />
		</IconButton>
	);
};

/**
 * Home's band at the window's top, in the tab strip's place: only what a window needs, the traffic lights' room and,
 * with a workspace open, Back to it, where the sidebar's controls start. Home is a place rather than a tab, so the
 * band holds no tabs and no house. Its empty space drags the window.
 */
export const HomeBand: React.FC<{ onBack?: () => void }> = (props) => {
	const { onBack } = props;
	return (
		<div
			data-tauri-drag-region
			className={cn(
				'bg-base-300 flex h-10 w-full shrink-0 items-center',
				hasTrafficLights ? 'pl-21.5' : 'pl-2'
			)}
		>
			{onBack != null ? (
				<IconButton label="Back" shortcut="⌘[" onClick={onBack}>
					<ArrowLeftIcon />
				</IconButton>
			) : null}
		</div>
	);
};

/** The window while no workspace is open: Home under its band, with nothing to go back to */
export const HomeWindow: React.FC<{ home: THomeActions }> = (props) => {
	const { home } = props;
	return (
		<div className="bg-base-300 flex h-full flex-col">
			<HomeBand />
			<main className="flex min-h-0 flex-1 px-2 pb-2">
				<Home home={home} here={null} />
			</main>
		</div>
	);
};
