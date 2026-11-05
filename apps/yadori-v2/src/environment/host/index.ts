import { createBrowserHost } from './browser';
import { createTauriHost } from './tauri';
import type { THost } from './types';

export * from './browser';
export * from './types';

const isTauri = '__TAURI_INTERNALS__' in window;

/** The app is in the Tauri shell, or in a plain browser with the same code path */
export const host: THost = isTauri ? createTauriHost() : createBrowserHost();
