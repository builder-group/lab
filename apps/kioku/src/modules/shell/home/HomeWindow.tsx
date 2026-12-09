import React from 'react';
import { HouseIcon, IconButton } from '@/components';
import { CommandPalette } from '../palette/CommandPalette';
import { WindowPalette } from '../palette/WindowPalette';
import { readSidebarWidth } from '../ShellCx';
import type { WindowCx } from '../window/WindowCx';
import { WindowPlaces } from '../window/WindowPlaces';
import type { THomeActions } from './Home';

/** The house at the start of the workspace's tab strip, Figma's before its file tabs, which goes to Home */
export const HomeButton: React.FC<{ onClick: () => void }> = (props) => {
	const { onClick } = props;
	return (
		<IconButton label="Home" shape="round" className="mr-1.5 shrink-0" onClick={onClick}>
			<HouseIcon />
		</IconButton>
	);
};

/** The window while no workspace is open: Home or Kioku settings, with no workspace to go back to */
export const HomeWindow: React.FC<{ window: WindowCx; home: THomeActions }> = (props) => {
	const { window: place, home } = props;
	return (
		<div className="bg-base-300 flex h-full flex-col">
			<WindowPlaces window={place} home={home} here={null} sidebarWidth={readSidebarWidth()} />
			<CommandPalette window={place}>
				{(close) => <WindowPalette window={place} home={home} here={null} close={close} />}
			</CommandPalette>
		</div>
	);
};
