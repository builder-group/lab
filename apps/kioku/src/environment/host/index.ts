import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { connectBridge } from './bridge';

// Note: before anything calls a command, so every call goes through the bridge in a plain browser. Unit tests run
// without a window and call no commands.
if (typeof window !== 'undefined' && !isTauri()) {
	// Only set by the e2e config, so parallel checkouts can use their own ports
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	connectBridge(import.meta.env.VITE_KIOKU_BRIDGE ?? 'http://127.0.0.1:1461');
}

/**
 * The Rust commands and events, and their types, generated from src-tauri/src/app/commands.rs. Every command
 * resolves to its value or throws, see ./errors.ts.
 */
export * from './bindings.gen';
export { CommandError, errorMessage, isErrorKind } from './errors';

/**
 * A URL that loads an image or other media file of a workspace the app opened, for `<img src>`. Served by the
 * `kioku-file` protocol in src-tauri/src/app/mod.rs, or the bridge's `/file/` in the browser.
 */
export function mediaUrl(rootPath: string, path: string): string {
	return convertFileSrc(`${rootPath.replace(/\/+$/, '')}/${path}`, 'kioku-file');
}
