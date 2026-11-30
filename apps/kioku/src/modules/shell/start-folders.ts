import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { commands } from '@/environment';

/*
 * The workspaces this device remembers: the last one opened, the five opened most recently for the open screen, and
 * whether the app opens the last one on start, Notion's "Open on start". Device state in the window's storage, see
 * docs/decisions/personal-settings-on-the-device.md.
 */

const LAST_KEY = 'kioku:last-workspace';
const RECENT_KEY = 'kioku:recent-workspaces';
const OPEN_ON_START_KEY = 'kioku:open-on-start';

/** What opens when the app starts without a folder given: the last workspace, or the open screen to choose one */
export type TOpenOnStart = 'last' | 'choose';

export const $openOnStart = createState<TOpenOnStart>(readOpenOnStart());

export function useOpenOnStart(): { value: TOpenOnStart; set: (value: TOpenOnStart) => void } {
	return { value: useFeatureState($openOnStart), set: setOpenOnStart };
}

/** Remembers `path` as the last workspace and the first of the recent ones */
export function rememberFolder(path: string): void {
	write(LAST_KEY, path);
	write(
		RECENT_KEY,
		JSON.stringify([path, ...recentFolders().filter((p) => p !== path)].slice(0, 5))
	);
}

/** Forgets the last workspace, as closing one does, so the next start shows the open screen */
export function forgetLastFolder(): void {
	try {
		localStorage.removeItem(LAST_KEY);
	} catch {
		// Nothing kept to forget
	}
}

/** Takes `path` off the remembered ones, for a folder that isn't there any more */
export function forgetFolder(path: string): void {
	if (read(LAST_KEY) === path) {
		forgetLastFolder();
	}
	write(RECENT_KEY, JSON.stringify(recentFolders().filter((p) => p !== path)));
}

export function recentFolders(): string[] {
	try {
		const parsed: unknown = JSON.parse(read(RECENT_KEY) ?? '[]');
		return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
	} catch {
		return [];
	}
}

/**
 * The workspace to open on start: the last one when Open on start says so and its folder is still there. A folder
 * that was moved or deleted, or a word that was never one, is forgotten, and the open screen shows instead.
 */
export async function startFolder(): Promise<string | null> {
	const last = read(LAST_KEY);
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
	write(OPEN_ON_START_KEY, value);
}

function readOpenOnStart(): TOpenOnStart {
	return read(OPEN_ON_START_KEY) === 'choose' ? 'choose' : 'last';
}

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Not kept when storage is unavailable
	}
}
