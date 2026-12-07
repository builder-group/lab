import React from 'react';
import { useLibrary, type TStoredSpec } from './LibraryProvider';

export type TTheme = 'system' | 'light' | 'dark';

/**
 * Keeps `.dark` on <html> in step with the chosen theme, kept on this device through the library's storage, and tells
 * the app's `onThemeChange` as it applies, such as for a native window. `LibraryProvider` provides it.
 */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	const { storage, onThemeChange } = useLibrary();
	const record = React.useMemo(() => storage.record(THEME), [storage]);
	const [theme, setTheme] = React.useState<TTheme>(record.read);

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

	const chooseTheme = React.useCallback(
		(next: TTheme) => {
			record.write(next);
			setTheme(next);
		},
		[record]
	);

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
export const THEME: TStoredSpec<TTheme> = {
	name: 'theme',
	version: 1,
	is: (value): value is TTheme => THEMES.includes(value as TTheme),
	fallback: 'system'
};
