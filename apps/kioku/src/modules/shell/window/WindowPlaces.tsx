import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { ErrorBoundary } from '@/components';
import { Home, type THomeActions, type THomeHere } from '../home/Home';
import { HomeSidebar } from '../home/HomeSidebar';
import { KiokuSettings, KiokuSettingsSidebar } from '../settings/KiokuSettings';
import { SidebarMain, SidebarPanel } from '../sidebar/SidebarPanel';
import { PaneFailed } from '../start/WindowFailed';
import type { WindowCx } from './WindowCx';

/**
 * The window's own screens below the top bar, Home and the Kioku settings tab, each laid out as a workspace's is: the
 * sidebar, in the same frame at the same width, and the screen's card beside it. Shows nothing while the window shows
 * the workspace's tab.
 */
export const WindowPlaces: React.FC<TWindowPlacesProps> = (props) => {
	const { window: place, home, here } = props;
	const shown = useFeatureState(place.$place);
	if (shown === 'workspace') {
		return null;
	}
	return (
		<div className="flex min-h-0 flex-1">
			<SidebarPanel frame={place.sidebar}>
				{shown === 'home' ? (
					<HomeSidebar window={place} home={home} />
				) : (
					<KiokuSettingsSidebar
						window={place}
						workspaces={home.workspaces}
						onOpenWorkspace={(path) =>
							here?.path === path ? here.onOpenSettings() : home.onOpenSettings(path)
						}
					/>
				)}
			</SidebarPanel>
			{shown === 'home' ? (
				<SidebarMain frame={place.sidebar}>
					<ErrorBoundary fallback={homeFailed}>
						<Home home={home} here={here} />
					</ErrorBoundary>
				</SidebarMain>
			) : (
				// A settings page holds the `main` of its own
				<SidebarMain frame={place.sidebar} as="div">
					<KiokuSettings window={place} />
				</SidebarMain>
			)}
		</div>
	);
};

function homeFailed(message: string): React.ReactNode {
	return <PaneFailed message={message} />;
}

interface TWindowPlacesProps {
	window: WindowCx;
	home: THomeActions;
	/** The workspace open in the window, `null` while none is */
	here: THomeHere | null;
}
