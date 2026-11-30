import { isTauri } from '@tauri-apps/api/core';
import { Menu } from '@tauri-apps/api/menu';
import {
	commands,
	events,
	type AppMenu,
	type BackupProgress,
	type FilesChanged,
	type ImportProgress,
	type IndexProgress
} from './host';

/** Runs inside the Tauri app, so native menus, window controls and Finder are there */
export const isNative = isTauri();

/** The macOS window has traffic lights over the top left corner of the page */
export const hasTrafficLights =
	isNative && typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');

export type TContextMenuItem =
	{ label: string; onSelect: () => void; isEnabled?: boolean } | { separator: true };

/** Opens a native context menu at the pointer. Returns false outside the app, where the caller can fall back. */
export async function showContextMenu(items: TContextMenuItem[]): Promise<boolean> {
	if (!isNative) {
		return false;
	}
	const menu = await Menu.new({
		items: items.map((item) =>
			'separator' in item
				? { item: 'Separator' as const }
				: { text: item.label, enabled: item.isEnabled ?? true, action: item.onSelect }
		)
	});
	await menu.popup();
	return true;
}

/**
 * Opens a url, email or phone property's link with the system, adding `mailto:` or `tel:` for addresses and
 * numbers. In the browser build it opens a tab.
 */
export function openLink(type: 'url' | 'email' | 'phone', value: string): void {
	const trimmed = value.trim();
	const url =
		type === 'email'
			? `mailto:${trimmed}`
			: type === 'phone'
				? `tel:${trimmed.replace(/[^\d+]/g, '')}`
				: /^[a-z][a-z\d+.-]*:/i.test(trimmed)
					? trimmed
					: `https://${trimmed}`;
	if (isNative) {
		void commands.openUrl(url).catch((error: unknown) => console.error(error));
	} else {
		window.open(url, '_blank', 'noopener');
	}
}

/**
 * Calls `handler` when files of the workspace at `root` changed: written by the app, or seen by the workspace's
 * watcher with `external` set. See `FilesChanged` in src-tauri/src/modules/pages/apply.rs and
 * src-tauri/src/modules/files/watcher.rs.
 */
export function onFilesChanged(root: string, handler: (change: FilesChanged) => void): () => void {
	const unlisten = events.filesChanged.listen((event) => {
		if (isSameRoot(event.payload.root, root)) {
			handler(event.payload);
		}
	});
	return () => void unlisten.then((stop) => stop());
}

/** Calls `handler` when a version or branch of the workspace at `root` moved, in the app or outside it */
export function onVersionsChanged(root: string, handler: () => void): () => void {
	const unlisten = events.versionsChanged.listen((event) => {
		if (isSameRoot(event.payload.root, root)) {
			handler();
		}
	});
	return () => void unlisten.then((stop) => stop());
}

function isSameRoot(a: string, b: string): boolean {
	return a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
}

/** Calls `handler` with the progress of a running Notion import. See src-tauri/src/modules/import/mod.rs */
export function onImportProgress(handler: (progress: ImportProgress) => void): () => void {
	const unlisten = events.importProgress.listen((event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}

/**
 * Calls `handler` as the index reads many pages at once, such as on the first open of a big workspace. See
 * `IndexProgress` in src-tauri/src/modules/index/mod.rs.
 */
export function onIndexProgress(handler: (progress: IndexProgress) => void): () => void {
	const unlisten = events.indexProgress.listen((event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}

/** Calls `handler` as a sync uploads versions. See `BackupProgress` in src-tauri/src/modules/sync/remote.rs */
export function onBackupProgress(handler: (progress: BackupProgress) => void): () => void {
	const unlisten = events.backupProgress.listen((event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}

/**
 * Runs `flush` when the window closes or the app quits, then tells the app it may go on, so typing not written yet
 * reaches disk before the close version. The app waits at most a couple of seconds. See src-tauri/src/app/closing.rs.
 */
export function onAppClosing(flush: () => Promise<void>): () => void {
	const unlisten = events.appClosing.listen((event) => {
		void flush()
			.catch((error: unknown) => console.error(error))
			.finally(() => void commands.closingFlushed(event.payload));
	});
	return () => void unlisten.then((stop) => stop());
}

/** Calls `handler` when the person picks an app menu item that acts in the window. See src-tauri/src/app/menu.rs */
export function onAppMenu(handler: (command: AppMenu) => void): () => void {
	const unlisten = events.appMenu.listen((event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}
