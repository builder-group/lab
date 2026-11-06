/** Three themes as a trial for the owner to judge. The switch only shows in development. */
export type TTheme = 'native' | 'grounded' | 'neutral';
export type TScheme = 'system' | 'light' | 'dark';

/** Where the rolls live: a trial between a floating tray and the tool rail */
export type TRollPlace = 'tray' | 'rail';

export interface TAppearance {
	theme: TTheme;
	scheme: TScheme;
	rolls: TRollPlace;
}

export const THEME_LABELS: Record<TTheme, string> = {
	native: 'Native Mac',
	grounded: 'Grounded natural',
	neutral: 'Neutral quiet'
};

const STORAGE_KEY = 'yadori.appearance';

export function readAppearance(): TAppearance {
	try {
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<TAppearance> | null;
		return { theme: stored?.theme ?? 'native', scheme: stored?.scheme ?? 'system', rolls: stored?.rolls ?? 'tray' };
	} catch {
		return { theme: 'native', scheme: 'system', rolls: 'tray' };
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
}
