import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Menu } from '@tauri-apps/api/menu';
import type { TImportProgress } from './host';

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

/** Shows a file or folder selected in Finder. See src-tauri/src/menu.rs */
export function revealInFinder(absolutePath: string): Promise<void> {
	return invoke('reveal_in_finder', { path: absolutePath });
}

/** Calls `handler` with the progress of a running Notion import. See src-tauri/src/import/mod.rs */
export function onImportProgress(handler: (progress: TImportProgress) => void): () => void {
	if (!isNative) {
		return () => {};
	}
	const unlisten = listen<TImportProgress>('import-progress', (event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}

/** Items of the app menu that act in the window. See src-tauri/src/menu.rs */
export type TAppMenuCommand =
	'toggle_sidebar' | 'new_page' | 'open_today' | 'search' | 'save_version';

/** Calls `handler` when the person picks an app menu item that acts in the window */
export function onAppMenu(handler: (command: TAppMenuCommand) => void): () => void {
	if (!isNative) {
		return () => {};
	}
	const unlisten = listen<TAppMenuCommand>('app-menu', (event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}
