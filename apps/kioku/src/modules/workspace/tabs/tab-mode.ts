import { isReviewPlace } from './review-place';

/**
 * What a tab belongs to, and so what the sidebar shows while it is current: Home for pages, databases, folders and
 * empty tabs, Versions for changes and versions, Settings for the settings. See docs/decisions/tabs-and-modes.md.
 */
export type TTabMode = 'home' | 'versions' | 'settings';

/** The sections of Settings, each a place of the Settings tab */
export type TSettingsSection = 'preferences' | 'workspace' | 'sync' | 'shortcuts' | 'about';

/** The Versions tab while nothing is chosen in its sidebar */
export const VERSIONS_PLACE = 'kioku:versions';

/** The Settings tab on `section` */
export function settingsPlace(section: TSettingsSection): string {
	return `${SETTINGS_PREFIX}${section}`;
}

/** The section a place of the Settings tab shows, `null` for any other place */
export function parseSettingsPlace(place: string | null): TSettingsSection | null {
	if (place == null || !place.startsWith(SETTINGS_PREFIX)) {
		return null;
	}
	const section = place.slice(SETTINGS_PREFIX.length);
	return isSettingsSection(section) ? section : null;
}

/**
 * The mode of a tab's place. Pages are relative paths and never start with `review:` or `kioku:`, so a place can't
 * be taken for another kind.
 */
export function modeOf(place: string | null): TTabMode {
	if (place == null) {
		return 'home';
	}
	if (place === VERSIONS_PLACE || isReviewPlace(place)) {
		return 'versions';
	}
	return place.startsWith(SETTINGS_PREFIX) ? 'settings' : 'home';
}

/** Whether a place belongs to a mode other than Home, so it is never kept across a restart */
export function isModePlace(place: string | null): boolean {
	return modeOf(place) !== 'home';
}

const SETTINGS_PREFIX = 'kioku:settings/';

const SECTIONS: readonly TSettingsSection[] = [
	'preferences',
	'workspace',
	'sync',
	'shortcuts',
	'about'
];

function isSettingsSection(value: string): value is TSettingsSection {
	return (SECTIONS as readonly string[]).includes(value);
}
