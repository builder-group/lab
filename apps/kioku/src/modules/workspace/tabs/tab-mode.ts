import { isReviewPlace } from './review-place';

/**
 * What a tab belongs to, and so what the sidebar shows while it is current: Pages for pages, databases, folders and
 * empty tabs, Versions for changes and versions, Settings for the settings. See docs/decisions/tabs-and-modes.md.
 */
export type TTabMode = 'pages' | 'versions' | 'settings';

/**
 * The sections of a workspace's settings, each a place of the Settings tab. The app's own settings, the same in every
 * workspace, are Kioku settings, the window's own tab rather than a place of a workspace's tabs.
 */
export type TSettingsSection = 'workspace' | 'connections' | 'apps' | 'sync';

/** The Versions tab while nothing is chosen in its sidebar */
export const VERSIONS_PLACE = 'kioku:versions';

/**
 * The Settings tab on `section`, and on a part of it where the section has parts, such as a category of Components,
 * so the tab comes back to the part it showed
 */
export function settingsPlace(section: TSettingsSection, part?: string): string {
	return `${SETTINGS_PREFIX}${section}${part != null ? `/${part}` : ''}`;
}

/** The section a place of the Settings tab shows, `null` for any other place */
export function parseSettingsPlace(place: string | null): TSettingsSection | null {
	if (place == null || !place.startsWith(SETTINGS_PREFIX)) {
		return null;
	}
	const [section = ''] = place.slice(SETTINGS_PREFIX.length).split('/');
	return isSettingsSection(section) ? section : null;
}

/**
 * The part of its section a place of the Settings tab shows, `null` for a section's start or another place: what follows
 * the section, which may go deeper, such as an app's job, `example.feeds/job:pull`
 */
export function parseSettingsPart(place: string | null): string | null {
	if (place == null || parseSettingsPlace(place) == null) {
		return null;
	}
	const [, ...part] = place.slice(SETTINGS_PREFIX.length).split('/');
	return part.length > 0 ? part.join('/') : null;
}

/**
 * The mode of a tab's place. Pages are relative paths and never start with `review:` or `kioku:`, so a place can't
 * be taken for another kind.
 */
export function modeOf(place: string | null): TTabMode {
	if (place == null) {
		return 'pages';
	}
	if (place === VERSIONS_PLACE || isReviewPlace(place)) {
		return 'versions';
	}
	return place.startsWith(SETTINGS_PREFIX) ? 'settings' : 'pages';
}

/** Whether a place belongs to a mode other than Pages, so it is never kept across a restart */
export function isModePlace(place: string | null): boolean {
	return modeOf(place) !== 'pages';
}

const SETTINGS_PREFIX = 'kioku:settings/';

const SECTIONS: readonly TSettingsSection[] = ['workspace', 'connections', 'apps', 'sync'];

function isSettingsSection(value: string): value is TSettingsSection {
	return (SECTIONS as readonly string[]).includes(value);
}
