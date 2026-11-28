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

/** Shows a file or folder selected in Finder. See src-tauri/src/app/menu.rs */
export function revealInFinder(absolutePath: string): Promise<void> {
	return invoke('reveal_in_finder', { path: absolutePath });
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
		void invoke('open_url', { url }).catch((error: unknown) => console.error(error));
	} else {
		window.open(url, '_blank', 'noopener');
	}
}

/** Calls `handler` with the progress of a running Notion import. See src-tauri/src/modules/import/mod.rs */
export function onImportProgress(handler: (progress: TImportProgress) => void): () => void {
	if (!isNative) {
		return () => {};
	}
	const unlisten = listen<TImportProgress>('import-progress', (event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}

/**
 * Runs `flush` when the window closes or the app quits, then tells the app it may go on, so typing not written yet
 * reaches disk before the close version. The app waits at most a couple of seconds. See src-tauri/src/app/closing.rs.
 */
export function onAppClosing(flush: () => Promise<void>): () => void {
	if (!isNative) {
		return () => {};
	}
	const unlisten = listen<number>('app-closing', (event) => {
		void flush()
			.catch((error: unknown) => console.error(error))
			.finally(() => void invoke('closing_flushed', { id: event.payload }));
	});
	return () => void unlisten.then((stop) => stop());
}

/** Items of the app menu that act in the window. See src-tauri/src/app/menu.rs */
export type TAppMenuCommand =
	| 'toggle_sidebar'
	| 'show_changes'
	| 'new_page'
	| 'open_today'
	| 'search'
	| 'save_version'
	| 'new_tab'
	| 'close_tab'
	| 'reopen_closed_tab'
	| 'next_tab'
	| 'previous_tab';

/** Calls `handler` when the person picks an app menu item that acts in the window */
export function onAppMenu(handler: (command: TAppMenuCommand) => void): () => void {
	if (!isNative) {
		return () => {};
	}
	const unlisten = listen<TAppMenuCommand>('app-menu', (event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}
