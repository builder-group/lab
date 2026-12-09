import React from 'react';
import { useLibrary, useStoredSetting, type TSettingSpec } from './LibraryProvider';

export type TTheme = 'system' | 'light' | 'dark';

/**
 * Keeps `.dark` on <html> in step with the chosen theme, a setting through the library's storage, and tells
 * the app's `onThemeChange` as it applies, such as for a native window. `LibraryProvider` provides it.
 */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	const { onThemeChange } = useLibrary();
	const [theme, chooseTheme] = useStoredSetting(THEME);

	React.useEffect(() => {
		const query = window.matchMedia('(prefers-color-scheme: dark)');
		const apply = (): void => {
			const isDark = theme === 'dark' || (theme === 'system' && query.matches);
			document.documentElement.classList.toggle('dark', isDark);
			onThemeChange?.(theme, isDark);
		};
		apply();
		query.addEventListener('change', apply);
		return () => query.removeEventListener('change', apply);
	}, [theme, onThemeChange]);

	const value = React.useMemo(() => ({ theme, setTheme: chooseTheme }), [theme, chooseTheme]);
	return <ThemeContext value={value}>{children}</ThemeContext>;
};

export function useTheme(): TThemeContext {
	return React.use(ThemeContext);
}

interface TThemeContext {
	theme: TTheme;
	setTheme: (theme: TTheme) => void;
}

const ThemeContext = React.createContext<TThemeContext>({ theme: 'system', setTheme: () => {} });

const THEMES: readonly TTheme[] = ['system', 'light', 'dark'];

/** The theme chosen on this device; an app that paints before the library loads reads it by this name too */
export const THEME: TSettingSpec<TTheme> = {
	name: 'theme',
	is: (value): value is TTheme => THEMES.includes(value as TTheme),
	fallback: 'system'
};
