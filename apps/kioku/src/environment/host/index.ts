import { createBrowserHost } from './browser';
import { createTauriHost } from './tauri';
import type { THost } from './types';

export * from './types';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The Tauri shell with real files and git, or an in-memory workspace in a plain browser */
export const host: THost = isTauri ? createTauriHost() : createBrowserHost();
