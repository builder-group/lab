import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import {
	commands,
	deviceRecord,
	deviceSetting,
	isListOf,
	isNullOr,
	isOneOf,
	isString
} from '@/environment';

/*
 * The workspaces this device remembers: the last one opened, the eight opened most recently for Home, and
 * whether the app opens the last one on start, Notion's "Open on start". The workspaces are device records in the
 * window's storage, and Open on start a setting of the person's, see
 * docs/decisions/personal-state-stays-on-the-device.md.
 */

/** What opens when the app starts without a folder given: the last workspace, or Home to choose one */
export type TOpenOnStart = 'last' | 'choose';

const LAST_WORKSPACE = deviceRecord<string | null>({
	name: 'last-workspace',
	version: 1,
	is: isNullOr(isString),
	fallback: null
});
const RECENT_WORKSPACES = deviceRecord<string[]>({
	name: 'recent-workspaces',
	version: 1,
	is: isListOf(isString),
	fallback: []
});
const OPEN_ON_START = deviceSetting<TOpenOnStart>({
	name: 'openOnStart',
	is: isOneOf(['last', 'choose']),
	fallback: 'last'
});

// Workspaces Home lists at most, two rows of cards in a wide window
const RECENT_LIMIT = 8;

const $openOnStart = createState<TOpenOnStart>(OPEN_ON_START.read());
OPEN_ON_START.listen((value) => $openOnStart.set(value));

export function useOpenOnStart(): { value: TOpenOnStart; set: (value: TOpenOnStart) => void } {
	return { value: useFeatureState($openOnStart), set: setOpenOnStart };
}

/** Remembers `path` as the last workspace and the first of the recent ones */
export function rememberFolder(path: string): void {
	LAST_WORKSPACE.write(path);
	RECENT_WORKSPACES.write(
		[path, ...recentFolders().filter((p) => p !== path)].slice(0, RECENT_LIMIT)
	);
}

/** Forgets the last workspace, as closing one does, so the next start shows Home */
export function forgetLastFolder(): void {
	LAST_WORKSPACE.remove();
}

/** Takes `path` off the remembered ones, for a folder that isn't there any more */
export function forgetFolder(path: string): void {
	if (LAST_WORKSPACE.read() === path) {
		forgetLastFolder();
	}
	RECENT_WORKSPACES.write(recentFolders().filter((p) => p !== path));
}

export function recentFolders(): string[] {
	return RECENT_WORKSPACES.read();
}

/**
 * The workspace to open on start: the last one when Open on start says so and its folder is still there. A folder
 * that was moved or deleted, or a word that was never one, is forgotten, and Home shows instead.
 */
export async function startFolder(): Promise<string | null> {
	const last = LAST_WORKSPACE.read();
	if (last == null || $openOnStart.get() !== 'last') {
		return null;
	}
	if (await commands.folderExists(last)) {
		return last;
	}
	forgetFolder(last);
	return null;
}

function setOpenOnStart(value: TOpenOnStart): void {
	$openOnStart.set(value);
	OPEN_ON_START.write(value);
}
