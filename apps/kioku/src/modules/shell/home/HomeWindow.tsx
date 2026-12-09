import React from 'react';
import {
	HouseIcon,
	IconButton,
	NavButton,
	SettingsIcon,
	ToolbarCapsule,
	Tooltip
} from '@/components';
import { hasTrafficLights } from '@/environment';
import { cn } from '@/lib';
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
 * Home's band at the window's top, in the tab strip's place, which drags the window: with a workspace open, one
 * "← workspace" on its left, `back`, the way to the workspace the window came from, and on its right the app's settings.
 * Home is above the workspaces, so it has no page history to step through, no tabs, no house and no sidebar toggle.
 */
export const HomeBand: React.FC<{ back?: React.ReactNode }> = (props) => {
	const { back } = props;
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
			<AppSettingsButton />
		</div>
	);
};

/** The way from Home back to the open workspace, by its name */
export const HomeBack: React.FC<{ name: string; onBack: () => void }> = (props) => {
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

/**
 * The app's own settings, above any workspace: shown, and disabled until it has something to hold, so its place is
 * known. Its tooltip says what will come there; a wrapper takes the pointer and the keys, since a disabled button
 * takes neither.
 */
const AppSettingsButton: React.FC = () => (
	<Tooltip content="App settings: your license, account and updates will be here">
		<span tabIndex={0} className="focus-visible:outline-ring inline-flex rounded-full">
			<IconButton label="App settings" shape="round" disabled tabIndex={-1}>
				<SettingsIcon />
			</IconButton>
		</span>
	</Tooltip>
);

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
