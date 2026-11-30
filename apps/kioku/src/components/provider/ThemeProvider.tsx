import { getCurrentWindow } from '@tauri-apps/api/window';
import React from 'react';
import { isNative } from '@/environment';

export type TTheme = 'system' | 'light' | 'dark';

// Read by the script in index.html, which applies the theme before the first paint
const THEME_KEY = 'kioku:theme';
// The window background behind the page, see `--base-300` in styles.css and src-tauri/src/app/window.rs
const WINDOW_BACKGROUND = { light: '#F2F2F4', dark: '#09090A' } as const;

const ThemeContext = React.createContext<TThemeContext>({ theme: 'system', setTheme: () => {} });

interface TThemeContext {
	theme: TTheme;
	setTheme: (theme: TTheme) => void;
}

/** Keeps `.dark` on <html>, the native window theme and its background in step with the chosen theme */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	const [theme, setTheme] = React.useState<TTheme>(readTheme);

	React.useEffect(() => {
		const query = window.matchMedia('(prefers-color-scheme: dark)');
		const apply = (): void => {
			const isDark = theme === 'dark' || (theme === 'system' && query.matches);
			document.documentElement.classList.toggle('dark', isDark);
			if (isNative) {
				const win = getCurrentWindow();
				// Native menus and the title bar follow the window theme
				void win.setTheme(theme === 'system' ? null : theme).catch(console.error);
				void win
					.setBackgroundColor(isDark ? WINDOW_BACKGROUND.dark : WINDOW_BACKGROUND.light)
					.catch(console.error);
			}
		};
		apply();
		query.addEventListener('change', apply);
		return () => query.removeEventListener('change', apply);
	}, [theme]);

	const chooseTheme = React.useCallback((next: TTheme) => {
		localStorage.setItem(THEME_KEY, next);
		setTheme(next);
	}, []);

	const value = React.useMemo(() => ({ theme, setTheme: chooseTheme }), [theme, chooseTheme]);
	return <ThemeContext value={value}>{children}</ThemeContext>;
};

export function useTheme(): TThemeContext {
	return React.use(ThemeContext);
}

function readTheme(): TTheme {
	const stored = localStorage.getItem(THEME_KEY);
	return stored === 'light' || stored === 'dark' ? stored : 'system';
}
