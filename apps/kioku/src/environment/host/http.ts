import type {
	TAgentSetup,
	TChange,
	TConnectResult,
	TDiscarded,
	TFileEntry,
	THost,
	TImportSummary,
	TLastEdit,
	TRowPage,
	TRowQuery,
	TSearchHit,
	TSyncResult,
	TSyncStatus,
	TVersion,
	TWorkspaceInfo,
	TWrote
} from './types';

/**
 * The Rust commands over HTTP, for the web build and the e2e tests. Talks to `kioku serve`, see
 * src-tauri/src/app/bridge.rs. A `?workspace=<folder>` in the page URL opens that folder on launch.
 */
export function createHttpHost(
	// Only set by the e2e config, so parallel checkouts can use their own ports
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	bridgeUrl: string = import.meta.env.VITE_KIOKU_BRIDGE ?? 'http://127.0.0.1:1461'
): THost {
	const invoke = async <T>(command: string, args: Record<string, unknown> = {}): Promise<T> => {
		const response = await fetch(`${bridgeUrl}/invoke/${command}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(args)
		});
		const body: unknown = await response.json();
		if (!response.ok) {
			const message = (body as { error?: unknown } | null)?.error;
			throw new Error(typeof message === 'string' ? message : `${command} failed`);
		}
		return body as T;
	};

	return {
		launchWorkspace: async () =>
			new URLSearchParams(window.location.search).get('workspace') ??
			invoke<string | null>('launch_workspace'),
		openWorkspace: (path) => invoke<TWorkspaceInfo>('open_workspace', { path }),
		listFiles: (rootPath) => invoke<TFileEntry[]>('list_files', { rootPath }),
		mediaUrl: (rootPath, path) =>
			`${bridgeUrl}/file/${encodeURIComponent(`${rootPath.replace(/\/+$/, '')}/${path}`)}`,
		readText: (rootPath, path) => invoke<string>('read_text', { rootPath, path }),
		savePage: (rootPath, path, content, base) =>
			invoke<TWrote>('save_page', { rootPath, path, content, base }),
		writeText: (rootPath, path, content, base) =>
			invoke<TWrote>('write_text', { rootPath, path, content, base }),
		discardChange: (rootPath, path) => invoke<TDiscarded>('discard_change', { rootPath, path }),
		discardParts: (rootPath, path, seen, parts) =>
			invoke<undefined>('discard_parts', { rootPath, path, seen, parts }),
		removePath: (rootPath, path) => invoke<undefined>('remove_path', { rootPath, path }),
		renamePath: (rootPath, from, to) => invoke<undefined>('rename_path', { rootPath, from, to }),
		changes: (rootPath) => invoke<TChange[]>('changes', { rootPath }),
		keepChanges: (rootPath, changes) => invoke<string[]>('keep_changes', { rootPath, changes }),
		undoChange: (rootPath, path) => invoke<undefined>('undo_change', { rootPath, path }),
		revertChange: (rootPath, path) => invoke<undefined>('revert_change', { rootPath, path }),
		readBlob: (rootPath, spec) => invoke<string | null>('read_blob', { rootPath, spec }),
		saveVersion: (rootPath, paths, message) =>
			invoke<undefined>('save_version', { rootPath, paths, message }),
		makeVersion: (rootPath, name) => invoke<number>('make_version', { rootPath, name }),
		versionMessage: (rootPath) => invoke<string | null>('version_message', { rootPath }),
		// There's no window to close here; closing a workspace in the app saves its version itself
		versionOnClose: async () => {},
		branches: (rootPath) => invoke<string[]>('branches', { rootPath }),
		switchBranch: (rootPath, branch) => invoke<undefined>('switch_branch', { rootPath, branch }),
		versions: (rootPath, path) => invoke<TVersion[]>('versions', { rootPath, path }),
		syncStatus: (rootPath) => invoke<TSyncStatus>('sync_status', { rootPath }),
		setRemote: (rootPath, url) => invoke<undefined>('set_remote', { rootPath, url }),
		sync: (rootPath) => invoke<TSyncResult>('sync', { rootPath }),
		queryRows: (rootPath, query: TRowQuery) => invoke<TRowPage>('query_rows', { rootPath, query }),
		search: (rootPath, text, limit) => invoke<TSearchHit[]>('search', { rootPath, text, limit }),
		pageIcons: (rootPath) => invoke<Record<string, string>>('page_icons', { rootPath }),
		lastEdit: (rootPath, path) => invoke<TLastEdit | null>('last_edit', { rootPath, path }),
		blockEdit: (rootPath, path, text, from, to) =>
			invoke<TLastEdit | null>('block_edit', { rootPath, path, text, from, to }),
		// A browser can't name a file on disk, so it sends the bytes
		addFile: async (rootPath, folder, file) => {
			if ('source' in file) {
				throw new Error('The browser adds files by their bytes');
			}
			return invoke<string>('add_file', {
				rootPath,
				folder,
				name: file.name,
				bytes: Array.from(file.bytes)
			});
		},
		connectAgent: async (rootPath): Promise<TConnectResult> => ({
			kind: 'notFound',
			setup: await invoke<TAgentSetup>('agent_setup', { rootPath })
		}),
		agentSetup: (rootPath) => invoke<TAgentSetup>('agent_setup', { rootPath }),
		importNotion: (rootPath, sourcePath) =>
			invoke<TImportSummary>('import_notion', { rootPath, sourcePath }),
		linkRow: (rootPath, folder, path, property, target, linked) =>
			invoke<string>('link_row', { rootPath, folder, path, property, target, linked })
	};
}
