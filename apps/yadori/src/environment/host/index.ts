import { isWebLink } from './web-link';
import { createBrowserHost } from './browser';
import { createTauriHost } from './tauri';
import type { THost } from './types';

export * from './browser';
export * from './types';
export * from './web-link';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The app is in the Tauri shell, or in a plain browser with the same code path */
export const host: THost = isTauri ? createTauriHost() : createBrowserHost();

export function openLink(url: string): void {
	if (isWebLink(url)) {
		host.openWebLink?.(url);
	}
}
