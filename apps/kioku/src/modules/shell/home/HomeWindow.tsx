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
 * Home's band at the window's top, in the tab strip's place: the traffic lights' room, which drags the window, and with
 * a workspace open the window's navigation where it always sits, `children`, so a person goes back as on any screen.
 * Home is a place rather than a tab, so the band holds no tabs and no house.
 */
export const HomeBand: React.FC<{ children?: React.ReactNode }> = (props) => {
	const { children } = props;
	return (
		<div
			data-tauri-drag-region
			className="density-bar bg-base-300 flex h-(--h-tab-band) w-full shrink-0 items-center"
		>
			{children}
		</div>
	);
};

/** The window while no workspace is open: Home under an empty band, with nothing to go back to */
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
