import React from 'react';
import { HouseIcon, IconButton } from '@/components';
import { Home, type THomeActions } from './Home';

/** The house at the start of the workspace's tab strip, Figma's before its file tabs, which goes to Home */
export const HomeButton: React.FC<{ onClick: () => void }> = (props) => {
	const { onClick } = props;
	return (
		<IconButton label="Home" shape="round" className="mr-1.5 shrink-0" onClick={onClick}>
			<HouseIcon />
		</IconButton>
	);
};

/**
 * Home's band at the window's top, in the tab strip's place: only the traffic lights' room, which drags the window.
 * Home is a place rather than a tab, so the band holds no tabs, no house and no Back; the open workspace's card, ⌘[
 * and Escape go back.
 */
export const HomeBand: React.FC = () => {
	return (
		<div
			data-tauri-drag-region
			className="density-bar bg-base-300 h-(--h-tab-band) w-full shrink-0"
		/>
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
