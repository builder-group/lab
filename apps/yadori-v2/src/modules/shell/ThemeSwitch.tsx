import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { storeAppearance, THEME_LABELS, type TAppearance, type TScheme, type TTheme } from './appearance';
import { useShellCx } from './ShellProvider';

/** Development only: the three themes in trial, for the owner to judge in the real app */
export const ThemeSwitch: React.FC = () => {
	const shell = useShellCx();
	const appearance = useFeatureState(shell.$appearance);

	const change = (next: TAppearance): void => {
		shell.$appearance.set(next);
		storeAppearance(next);
	};

	return (
		<div
			className="border-line text-micro text-ink-2 flex w-[var(--size-left-panel)] shrink-0 items-center gap-1 border-t px-2 py-1"
			data-testid="theme-switch"
		>
			<select
				aria-label="Theme"
				className="min-w-0 flex-1 bg-transparent outline-none"
				onChange={(event) => {
					change({ ...appearance, theme: event.currentTarget.value as TTheme });
				}}
				value={appearance.theme}
			>
				{(Object.keys(THEME_LABELS) as TTheme[]).map((theme) => (
					<option key={theme} value={theme}>
						{THEME_LABELS[theme]}
					</option>
				))}
			</select>
			<select
				aria-label="Light or dark"
				className="bg-transparent outline-none"
				onChange={(event) => {
					change({ ...appearance, scheme: event.currentTarget.value as TScheme });
				}}
				value={appearance.scheme}
			>
				<option value="system">System</option>
				<option value="light">Light</option>
				<option value="dark">Dark</option>
			</select>
		</div>
	);
};
