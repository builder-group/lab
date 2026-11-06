/** Three themes as a trial for the owner to judge. The switch only shows in development. */
export type TTheme = 'native' | 'grounded' | 'neutral';
export type TScheme = 'system' | 'light' | 'dark';

/** Where the rolls live: a trial between a floating tray and the tool rail */
export type TRollPlace = 'tray' | 'rail';

/**
 * How parts are added and connected, a trial: one add panel with rolls in the sidebar, or a Catalog tab with rolls in a tray.
 * Only development can leave the first, from the switch at the sidebar's foot, Cmd+K or `?adding=tray` in the address.
 */
export type TAdding = 'panel' | 'tray';

export interface TAppearance {
	theme: TTheme;
	scheme: TScheme;
	rolls: TRollPlace;
	adding: TAdding;
}

export const THEME_LABELS: Record<TTheme, string> = {
	native: 'Native Mac',
	grounded: 'Grounded',
	neutral: 'Neutral'
};

const STORAGE_KEY = 'yadori.appearance';

function readAdding(stored: TAdding | undefined): TAdding {
	if (!import.meta.env.DEV) {
		return 'panel';
	}
	if (typeof window === 'undefined') {
		return stored ?? 'panel';
	}
	const asked = new URLSearchParams(window.location.search).get('adding');
	return asked === 'tray' || asked === 'panel' ? asked : (stored ?? 'panel');
}

export function readAppearance(): TAppearance {
	try {
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<TAppearance> | null;
		return { theme: stored?.theme ?? 'native', scheme: stored?.scheme ?? 'system', rolls: stored?.rolls ?? 'tray', adding: readAdding(stored?.adding) };
	} catch {
		return { theme: 'native', scheme: 'system', rolls: 'tray', adding: readAdding(undefined) };
	}
}

export function storeAppearance(appearance: TAppearance): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
	} catch {
		// A private window can refuse storage, and the appearance simply isn't remembered
	}
}

export function applyAppearance(appearance: TAppearance, isSystemDark: boolean): void {
	const root = document.documentElement;
	const isDark = appearance.scheme === 'dark' || (appearance.scheme === 'system' && isSystemDark);
	root.dataset['theme'] = appearance.theme;
	root.dataset['scheme'] = isDark ? 'dark' : 'light';
	root.dataset['adding'] = appearance.adding;
}
