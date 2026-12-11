import {
	AppWindowIcon,
	ComponentIcon,
	FolderIcon,
	HistoryIcon,
	InfoIcon,
	KeyboardIcon,
	PaletteIcon,
	PlugIcon,
	SlidersHorizontalIcon,
	type TIcon
} from '@/components';
import type { TSettingsSection } from '../../workspace';
import { useDeveloperTools } from './developer-tools';

/*
 * Settings come in two scopes, each one place: Kioku settings, the app's on this Mac and the same in every workspace,
 * the window's own tab, and workspace settings, one workspace's, the sidebar's Workspace settings mode inside it.
 * Every section, and so every setting, belongs to exactly one. See docs/decisions/personal-state-stays-on-the-device.md.
 */

/** Whose a setting is: the app's on this Mac, or the open workspace's */
export type TSettingsScope = 'kioku' | 'workspace';

/** The sections of Kioku settings, the window's own tab */
export type TKiokuSection = 'general' | 'appearance' | 'shortcuts' | 'about' | 'components';

/** A section of either scope */
export type TAnySection = TKiokuSection | TSettingsSection;

export interface TSectionInfo<TId extends TAnySection = TAnySection> {
	id: TId;
	scope: TSettingsScope;
	label: string;
	icon: TIcon;
	/** Listed only while Developer tools is on */
	isDeveloper?: boolean;
}

/** Kioku settings' sections, in its sidebar's order, with no heading over them, as System Settings lists its own */
const KIOKU_SECTIONS: TSectionInfo<TKiokuSection>[] = [
	{ id: 'general', scope: 'kioku', label: 'General', icon: SlidersHorizontalIcon },
	{ id: 'appearance', scope: 'kioku', label: 'Appearance', icon: PaletteIcon },
	{ id: 'shortcuts', scope: 'kioku', label: 'Shortcuts', icon: KeyboardIcon },
	{ id: 'about', scope: 'kioku', label: 'About', icon: InfoIcon },
	{ id: 'components', scope: 'kioku', label: 'Components', icon: ComponentIcon, isDeveloper: true }
];

/**
 * A workspace's settings' sections, in Workspace settings' order, with no heading over them, as Kioku settings lists
 * its own: the workspace around them says whose they are. `workspace` is its General, the folder's name and place.
 */
export const WORKSPACE_SECTIONS: TSectionInfo<TSettingsSection>[] = [
	{ id: 'workspace', scope: 'workspace', label: 'General', icon: FolderIcon },
	{ id: 'connections', scope: 'workspace', label: 'Connections', icon: PlugIcon },
	{ id: 'apps', scope: 'workspace', label: 'Apps', icon: AppWindowIcon },
	{ id: 'sync', scope: 'workspace', label: 'Versions and backup', icon: HistoryIcon }
];

/** A section's place, name and icon */
export function sectionInfo(id: TAnySection): TSectionInfo {
	return (
		[...KIOKU_SECTIONS, ...WORKSPACE_SECTIONS].find((section) => section.id === id) ??
		(KIOKU_SECTIONS[0] as TSectionInfo)
	);
}

/** Kioku settings' sections listed now, Components only while Developer tools is on */
export function useKiokuSections(): TSectionInfo<TKiokuSection>[] {
	const developerTools = useDeveloperTools();
	return KIOKU_SECTIONS.filter((section) => section.isDeveloper !== true || developerTools.isOn);
}

/** Whether `id` names a section of Kioku settings */
export function isKiokuSection(id: string): id is TKiokuSection {
	return KIOKU_SECTIONS.some((section) => section.id === id);
}
