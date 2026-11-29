import type { ThemeRegistration } from 'shiki';

/** Code blocks' Shiki theme for `mode`, loaded on first use, for other views of code such as review's line diff */
export async function loadCodeTheme(mode: 'light' | 'dark'): Promise<ThemeRegistration> {
	const theme =
		mode === 'light'
			? await import('./code-themes/capy-light.json')
			: await import('./code-themes/capy-dark.json');
	return theme.default as ThemeRegistration;
}
