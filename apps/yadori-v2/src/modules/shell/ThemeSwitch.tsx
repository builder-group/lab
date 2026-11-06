import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { storeAppearance, THEME_LABELS, type TAdding, type TAppearance, type TRollPlace, type TScheme, type TTheme } from './appearance';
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
			<span className="text-ink-3 shrink-0 font-medium">Dev</span>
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
			<select
				aria-label="How parts are added"
				className="bg-transparent outline-none"
				data-testid="adding-switch"
				onChange={(event) => {
					change({ ...appearance, adding: event.currentTarget.value as TAdding });
				}}
				value={appearance.adding}
			>
				<option value="panel">Add panel</option>
				<option value="tray">Tray</option>
			</select>
			{appearance.adding === 'tray' ? (
				<select
					aria-label="Where the rolls live"
					className="bg-transparent outline-none"
					data-testid="roll-place-switch"
					onChange={(event) => {
						change({ ...appearance, rolls: event.currentTarget.value as TRollPlace });
					}}
					value={appearance.rolls}
				>
					<option value="tray">Tray</option>
					<option value="rail">Rail</option>
				</select>
			) : null}
		</div>
	);
};
