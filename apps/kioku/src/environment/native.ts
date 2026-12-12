import { isTauri } from '@tauri-apps/api/core';
import {
	commands,
	events,
	type AppMenu,
	type BackupProgress,
	type FilesChanged,
	type ImportProgress,
	type IndexProgress,
	type MenuState
} from './host';

/** Runs inside the Tauri app, so native menus, window controls and Finder are there */
export const isNative = isTauri();

/** The macOS window has traffic lights over the top left corner of the page */
export const hasTrafficLights =
	isNative && typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');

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
 * Where the app serves the page that plays YouTube videos, `http://127.0.0.1:<port>`, asked once; `null` when it
 * isn't running. See src-tauri/src/modules/link_previews/player.rs.
 */
export function videoPlayerOrigin(): Promise<string | null> {
	videoPlayer ??= commands.videoPlayerOrigin().catch(() => null);
	return videoPlayer;
}

let videoPlayer: Promise<string | null> | null = null;

/**
 * Whether the page at `url` refuses to be shown in a frame, by its answer's headers, asked once per address while
 * the window runs; `false` when it can't be asked. See `link_previews::refuses_frames` in Rust.
 */
export function refusesFrames(url: string): Promise<boolean> {
	let asked = frameRefusals.get(url);
	if (asked == null) {
		asked = commands.refusesFrames(url).catch(() => false);
		frameRefusals.set(url, asked);
	}
	return asked;
}

const frameRefusals = new Map<string, Promise<boolean>>();

/**
 * Where a PDF on the web whose site refuses frames is served for the window's PDF viewer, fetched once per address
 * while the window runs; `null` when it can't be. See `link_previews::pdf` in Rust.
 */
export function webPdf(url: string): Promise<string | null> {
	let served = webPdfs.get(url);
	if (served == null) {
		served = commands.webPdf(url).catch(() => null);
		webPdfs.set(url, served);
	}
	return served;
}

const webPdfs = new Map<string, Promise<string | null>>();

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

/** Calls `handler` when anything under the workspace's `.kioku/apps/` changed, in the app or outside it */
export function onAppsChanged(root: string, handler: () => void): () => void {
	const unlisten = events.appsChanged.listen((event) => {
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

/**
 * Tells the app menu what the window shows, so View's toggles say Show or Hide and Find is on only where a page can
 * find. Nothing in the browser build, which has no app menu. See src-tauri/src/app/menu.rs
 */
export function setMenuState(state: MenuState): void {
	if (isNative) {
		void commands.setMenuState(state).catch((error: unknown) => console.error(error));
	}
}

/** Calls `handler` when the person picks an app menu item that acts in the window. See src-tauri/src/app/menu.rs */
export function onAppMenu(handler: (command: AppMenu) => void): () => void {
	const unlisten = events.appMenu.listen((event) => handler(event.payload));
	return () => void unlisten.then((stop) => stop());
}

/**
 * Notes an error of the window in Kioku's log, with `where` it happened, such as a component's stack, see
 * `environment::log` in src-tauri. A log that can't be written loses only the note.
 */
export function logError(error: unknown, where?: string): void {
	const message =
		error instanceof Error
			? `${error.name}: ${error.message}\n${error.stack ?? ''}`
			: String(error);
	commands.logWindowError(where == null ? message : `${message}\n${where}`).catch(() => undefined);
}
