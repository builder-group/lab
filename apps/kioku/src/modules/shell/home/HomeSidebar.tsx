import React from 'react';
import { SettingsIcon, SidebarRow } from '@/components';
import { appConfig } from '@/environment';
import { SearchField } from '../sidebar/SearchField';
import type { WindowCx } from '../window/WindowCx';
import type { THomeActions } from './Home';
import { HOME_ACTIONS } from './home-actions';

/**
 * Home's sidebar, laid out as a workspace's: Notion's search on top, then the ways to start a workspace as its rows,
 * New workspace…, Open folder…, Import from Notion… and Take the tour, in the order the New tab lists its own, and at
 * its foot the way to Kioku settings, as Notion's sidebar keeps Settings at its foot. Home's card shows what the person
 * comes back to.
 */
export const HomeSidebar: React.FC<{ window: WindowCx; home: THomeActions }> = (props) => {
	const { window: place, home } = props;
	return (
		<>
			<div className="flex shrink-0 flex-col px-2.5 pb-2">
				<SearchField label="Search" onClick={() => place.$isPaletteOpen.set(true)} />
			</div>
			<div
				role="group"
				aria-label="Start a workspace"
				className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pt-1 pb-2"
			>
				{HOME_ACTIONS.map((action) => (
					<SidebarRow
						key={action.id}
						type="button"
						title={action.detail}
						onClick={() => action.run(home)}
					>
						<action.icon />
						<span className="label-fade flex-1">{action.title}</span>
					</SidebarRow>
				))}
			</div>
			<footer className="border-separator flex shrink-0 flex-col border-t-[0.5px] px-2.5 py-2">
				<SidebarRow type="button" onClick={() => place.openSettings()}>
					<SettingsIcon />
					<span className="label-fade flex-1">{appConfig.name} settings</span>
				</SidebarRow>
			</footer>
		</>
	);
};
