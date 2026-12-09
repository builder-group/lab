import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { IconButton, NavButton, SettingsIcon, ToolbarCapsule } from '@/components';
import { appConfig, hasTrafficLights } from '@/environment';
import { cn } from '@/lib';
import { Home, type THomeActions, type THomeHere } from '../home/Home';
import { KiokuSettings } from '../settings/KiokuSettings';
import type { WindowCx } from './WindowCx';

/**
 * The places above the workspaces, Home and Kioku settings, each the window's whole below a band in the tab strip's
 * place. The band's left holds the way back, named by where it leads, "← <workspace>" or "← Home"; Home's right holds
 * the gear to Kioku settings. Neither has tabs, page arrows or the sidebar toggle, which are a workspace's. Shows
 * nothing while the window shows the workspace.
 */
export const WindowPlaces: React.FC<TWindowPlacesProps> = (props) => {
	const { window: place, home, here, workspaceName = null, sidebarWidth } = props;
	const shown = useFeatureState(place.$place);
	const settingsBack = useFeatureState(place.$settingsBack);
	if (shown === 'workspace') {
		return null;
	}
	const backTo =
		shown === 'home'
			? here != null
				? workspaceName
				: null
			: settingsBack === 'workspace' && here != null
				? workspaceName
				: 'Home';
	return (
		<>
			<PlaceBand
				back={backTo != null ? <PlaceBack name={backTo} onBack={() => place.back()} /> : null}
				trailing={
					shown === 'home' ? <KiokuSettingsButton onClick={() => place.openSettings()} /> : null
				}
			/>
			{shown === 'home' ? (
				<main className="flex min-h-0 flex-1 px-2 pb-2">
					<Home home={home} here={here} />
				</main>
			) : (
				<KiokuSettings
					window={place}
					sidebarWidth={sidebarWidth}
					workspaces={home.workspaces}
					onOpenWorkspace={(path) =>
						here?.path === path ? here.onOpenSettings() : home.onOpenSettings(path)
					}
				/>
			)}
		</>
	);
};

interface TWindowPlacesProps {
	window: WindowCx;
	home: THomeActions;
	/** The workspace open in the window, `null` while none is */
	here: THomeHere | null;
	/** The open workspace's name, which the way back to it says */
	workspaceName?: string | null;
	/** The workspace sidebar's width, which Kioku settings' sidebar keeps, so the two settings look alike */
	sidebarWidth: number;
}

/** The band of a place above the workspaces, in the tab strip's place, which drags the window */
const PlaceBand: React.FC<{ back: React.ReactNode; trailing: React.ReactNode }> = (props) => {
	const { back, trailing } = props;
	return (
		<div
			data-tauri-drag-region
			className={cn(
				'density-bar bg-base-300 flex h-(--h-tab-band) w-full shrink-0 items-center pr-2',
				hasTrafficLights ? 'pl-21.5' : 'pl-2'
			)}
		>
			{back}
			<div data-tauri-drag-region className="h-full min-w-2 flex-1" />
			{trailing}
		</div>
	);
};

/** The way back, by the name of where it leads */
const PlaceBack: React.FC<{ name: string; onBack: () => void }> = (props) => {
	const { name, onBack } = props;
	return (
		<ToolbarCapsule aria-label="Navigation" className="min-w-0">
			<NavButton
				title={name}
				label={`Back to ${name}`}
				onClick={onBack}
				className="max-w-(--w-menu-xl) px-3"
			/>
		</ToolbarCapsule>
	);
};

/** Home's way to Kioku settings, the app's own, as ⌘, and Kioku › Settings… go there */
const KiokuSettingsButton: React.FC<{ onClick: () => void }> = (props) => {
	const { onClick } = props;
	return (
		<IconButton label={`${appConfig.name} settings`} shortcut="⌘," shape="round" onClick={onClick}>
			<SettingsIcon />
		</IconButton>
	);
};
