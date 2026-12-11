import React from 'react';
import { CommandPalette } from '../palette/CommandPalette';
import { WindowPalette } from '../palette/WindowPalette';
import { TabStrip } from '../TabStrip';
import type { WindowCx } from '../window/WindowCx';
import { WindowPlaces } from '../window/WindowPlaces';
import type { THomeActions } from './Home';

/**
 * The window while no workspace is open: Home or the Kioku settings tab under the same top bar as a workspace's, its
 * strip holding only the house and Kioku settings
 */
export const HomeWindow: React.FC<{ window: WindowCx; home: THomeActions }> = (props) => {
	const { window: place, home } = props;
	return (
		<div className="bg-base-300 flex h-full flex-col">
			<TabStrip window={place} shell={null} />
			<WindowPlaces window={place} home={home} here={null} />
			<CommandPalette window={place}>
				{(close) => <WindowPalette window={place} home={home} here={null} close={close} />}
			</CommandPalette>
		</div>
	);
};
