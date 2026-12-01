import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { commands } from './bindings.gen';
import { connectBridge } from './bridge';
import { typedError } from './errors';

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
export { CommandError, isErrorKind } from './errors';

/**
 * Adds a file under its own name in `folder` of the workspace at `rootPath`, and answers its path, as `addFile`
 * does. The app sends the bytes as the request's body, so a long recording doesn't become a list of numbers in JSON,
 * see `add_file_bytes` in src-tauri/src/modules/pages/commands.rs; the browser build sends them through the bridge.
 */
export async function addFileBytes(
	rootPath: string,
	folder: string,
	name: string,
	bytes: Uint8Array
): Promise<string> {
	if (!isTauri()) {
		return commands.addFile(rootPath, folder, name, Array.from(bytes));
	}
	const headers = {
		'Kioku-Root': encodeURIComponent(rootPath),
		'Kioku-Folder': encodeURIComponent(folder),
		'Kioku-Name': encodeURIComponent(name)
	};
	return typedError(invoke<string>('add_file_bytes', bytes, { headers }));
}

/**
 * A URL that loads an image or other media file of a workspace the app opened, for `<img src>`. Served by the
 * `kioku-file` protocol in src-tauri/src/app/mod.rs, or the bridge's `/file/` in the browser.
 */
export function mediaUrl(rootPath: string, path: string): string {
	return convertFileSrc(`${rootPath.replace(/\/+$/, '')}/${path}`, 'kioku-file');
}
