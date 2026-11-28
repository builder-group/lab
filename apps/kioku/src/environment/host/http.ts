import type {
	TAgentSetup,
	TChange,
	TChangeSet,
	TConnectResult,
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
	TWorkspaceInfo
} from './types';

/**
 * The Rust commands over HTTP, for the web build and the e2e tests. Talks to `kioku serve`, see
 * src-tauri/src/bridge.rs. A `?workspace=<folder>` in the page URL opens that folder on launch.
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
		writeText: (rootPath, path, content) =>
			invoke<undefined>('write_text', { rootPath, path, content }),
		removePath: (rootPath, path) => invoke<undefined>('remove_path', { rootPath, path }),
		renamePath: (rootPath, from, to) => invoke<undefined>('rename_path', { rootPath, from, to }),
		changes: (rootPath) => invoke<TChange[]>('changes', { rootPath }),
		keepChanges: (rootPath, changes) => invoke<string[]>('keep_changes', { rootPath, changes }),
		undoChange: (rootPath, path) => invoke<undefined>('undo_change', { rootPath, path }),
		revertChange: (rootPath, path) => invoke<undefined>('revert_change', { rootPath, path }),
		readBlob: (rootPath, spec) => invoke<string | null>('read_blob', { rootPath, spec }),
		saveVersion: (rootPath, paths, message) =>
			invoke<undefined>('save_version', { rootPath, paths, message }),
		makeVersion: (rootPath, name, isOwnOnly) =>
			invoke<number>('make_version', { rootPath, name, isOwnOnly }),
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
		suggestions: (rootPath) => invoke<TChangeSet[]>('suggestions', { rootPath }),
		keepSuggestion: (rootPath, set, path) =>
			invoke<undefined>('keep_suggestion', { rootPath, set, path }),
		keepSuggestionOnTop: (rootPath, set, path) =>
			invoke<boolean>('keep_suggestion_on_top', { rootPath, set, path }),
		undoSuggestion: (rootPath, set, path) =>
			invoke<undefined>('undo_suggestion', { rootPath, set, path }),
		keepSuggestionPart: (rootPath, set, path, text) =>
			invoke<undefined>('keep_suggestion_part', { rootPath, set, path, text }),
		undoSuggestionPart: (rootPath, set, path, text) =>
			invoke<undefined>('undo_suggestion_part', { rootPath, set, path, text }),
		// The bridge never runs Claude Code, so the browser always gets the setup to copy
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
