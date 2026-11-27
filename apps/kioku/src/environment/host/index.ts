import { createHttpHost } from './http';
import { createTauriHost } from './tauri';
import type { THost } from './types';

export * from './types';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The Tauri shell, or in a plain browser the same Rust commands through `kioku serve` */
export const host: THost = isTauri ? createTauriHost() : createHttpHost();
