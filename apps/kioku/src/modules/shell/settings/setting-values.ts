import { useFeatureState } from 'feature-react/state';
import { useTheme } from '@/components';
import { useWeekStart } from '@/hooks';
import { useCodeWrap, useEmbedLoading, useSmartQuotes } from '../../editor';
import {
	IDLE_MINUTES,
	type TIdleMinutes,
	type TVersionSettings,
	type WorkspaceCx
} from '../../workspace';
import { useOpenOnStart } from '../start/start-folders';
import { useDeveloperTools } from './developer-tools';
import { useInterfaceSize, usePageTextSize } from './sizes';

/*
 * The words of the settings' choices, one list each for the row that sets it and for ⌘K, which shows a setting's
 * current value beside its name
 */

export const THEMES = [
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' },
	{ value: 'system', label: 'System' }
] as const;

export const EMBED_LOADING = [
	{ value: 'auto', label: 'Automatically' },
	{ value: 'click', label: 'On click' }
] as const;

export const OPEN_ON_START = [
	{ value: 'last', label: 'Last workspace' },
	{ value: 'choose', label: 'Choose a workspace' }
] as const;

// Make versions in one choice: after a break of so many minutes, or only by hand, which keeps the minutes for later
export const MANUAL = 'manual';
export const VERSION_MODES = [
	...IDLE_MINUTES.map((minutes) => ({
		value: String(minutes),
		label: `After a break of ${minutes} min`
	})),
	{ value: MANUAL, label: 'Only when I save' }
];

/** Make versions' choice for the versions' settings */
export function versionMode(settings: TVersionSettings): string {
	return settings.isAutomatic ? String(settings.idleMinutes) : MANUAL;
}

/** The versions' settings for Make versions' choice */
export function versionSettingsOf(
	mode: string
): { isAutomatic: false } | { isAutomatic: true; idleMinutes: TIdleMinutes } {
	return mode === MANUAL
		? { isAutomatic: false }
		: { isAutomatic: true, idleMinutes: Number(mode) as TIdleMinutes };
}

/** Each of Kioku settings' values in words, by the setting's id, as ⌘K shows them */
export function useKiokuSettingValues(): Partial<Record<string, string>> {
	const { theme } = useTheme();
	const interfaceSize = useInterfaceSize().value;
	const pageTextSize = usePageTextSize().value;
	const isWrapped = useCodeWrap().isWrapped;
	const isSmart = useSmartQuotes().isOn;
	const isMonday = useWeekStart().isMonday;
	const embeds = useEmbedLoading();
	const onStart = useOpenOnStart().value;
	const isDeveloper = useDeveloperTools().isOn;
	return {
		'theme': labelOf(THEMES, theme),
		'interface-size': percent(interfaceSize),
		'page-text-size': percent(pageTextSize),
		'wrap-code': onOff(isWrapped),
		'smart-quotes': onOff(isSmart),
		'week-start': onOff(isMonday),
		'load-embeds': labelOf(EMBED_LOADING, embeds),
		'open-on-start': labelOf(OPEN_ON_START, onStart),
		'developer-tools': onOff(isDeveloper)
	};
}

/** Each of a workspace's settings' values in words, by the setting's id, as ⌘K shows them */
export function useWorkspaceSettingValues(workspace: WorkspaceCx): Partial<Record<string, string>> {
	const name = useFeatureState(workspace.tree.$name);
	const versions = useFeatureState(workspace.versions.$settings);
	return {
		'workspace-name': name,
		'versions': labelOf(VERSION_MODES, versionMode(versions))
	};
}

function labelOf(options: readonly { value: string; label: string }[], value: string): string {
	return options.find((option) => option.value === value)?.label ?? value;
}

function onOff(isOn: boolean): string {
	return isOn ? 'On' : 'Off';
}

function percent(scale: number): string {
	return `${String(Math.round(scale * 100))}%`;
}
