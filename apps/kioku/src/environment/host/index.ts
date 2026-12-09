import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { commands, type AddedFile, type LinkForm } from './bindings.gen';
import { connectBridge } from './bridge';
import { typedError } from './errors';

// Note: before anything calls a command, so every call goes through the bridge in a plain browser. Unit tests run
// without a window and call no commands.
if (typeof window !== 'undefined' && !isTauri()) {
	// Only set by the e2e config, so parallel checkouts can use their own ports
	connectBridge(import.meta.env.VITE_KIOKU_BRIDGE ?? 'http://127.0.0.1:1461');
}

/**
 * The Rust commands and events, and their types, generated from src-tauri/src/app/commands.rs. Every command
 * resolves to its value or throws, see ./errors.ts.
 */
export * from './bindings.gen';
export { CommandError, isErrorKind } from './errors';

/**
 * Adds a file under its own name to the page whose file is `page` in the workspace at `rootPath`, and answers its
 * path and how the page links it in `form`, as `addFile` does. The app sends the bytes as the request's body, so a
 * long recording doesn't become a list of numbers in JSON, see `add_file_bytes` in
 * src-tauri/src/modules/pages/commands.rs; the browser build sends them through the bridge.
 */
export async function addFileBytes(
	rootPath: string,
	page: string,
	name: string,
	bytes: Uint8Array,
	form: LinkForm
): Promise<AddedFile> {
	if (!isTauri()) {
		return commands.addFile(rootPath, page, name, Array.from(bytes), form);
	}
	// The names `add_file_bytes` reads; only the app takes this path, so a test holds them, see index.test.ts
	const headers = {
		'Kioku-Root': encodeURIComponent(rootPath),
		'Kioku-Page': encodeURIComponent(page),
		'Kioku-Name': encodeURIComponent(name),
		'Kioku-LinkForm': encodeURIComponent(form)
	};
	return typedError(invoke<AddedFile>('add_file_bytes', bytes, { headers }));
}

/**
 * A URL that loads the media file the page or database whose file is `page` links as `src`, of a workspace the app
 * opened, for `<img src>`. Served by the `kioku-file` protocol in src-tauri/src/app/mod.rs, or the bridge's `/file/`
 * in the browser, which find the file as Rust reads a page's links.
 */
export function mediaUrl(rootPath: string, page: string, src: string): string {
	const file = convertFileSrc(`${rootPath.replace(/\/+$/, '')}/${page}`, 'kioku-file');
	return `${file}?src=${encodeURIComponent(src)}`;
}
