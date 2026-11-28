import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type {
	TAddedFile,
	TAgentSetup,
	TChange,
	TChangeSet,
	TConnectResult,
	TFileEntry,
	THost,
	TImportSummary,
	TLastEdit,
	TReviewedChange,
	TRowPage,
	TRowQuery,
	TSearchHit,
	TSyncResult,
	TSyncStatus,
	TVersion,
	TWorkspaceInfo
} from './types';

/** Calls into the Rust commands in src-tauri/src/commands.rs */
export function createTauriHost(): THost {
	return {
		launchWorkspace: () => invoke<string | null>('launch_workspace'),
		openWorkspace: (path: string) => invoke<TWorkspaceInfo>('open_workspace', { path }),
		// Served by the `kioku-file` protocol in src-tauri/src/lib.rs
		mediaUrl: (rootPath: string, path: string) =>
			convertFileSrc(`${rootPath.replace(/\/+$/, '')}/${path}`, 'kioku-file'),
		listFiles: (rootPath: string) => invoke<TFileEntry[]>('list_files', { rootPath }),
		readText: (rootPath: string, path: string) => invoke<string>('read_text', { rootPath, path }),
		writeText: (rootPath: string, path: string, content: string) =>
			invoke<undefined>('write_text', { rootPath, path, content }),
		removePath: (rootPath: string, path: string) =>
			invoke<undefined>('remove_path', { rootPath, path }),
		renamePath: (rootPath: string, from: string, to: string) =>
			invoke<undefined>('rename_path', { rootPath, from, to }),
		changes: (rootPath: string) => invoke<TChange[]>('changes', { rootPath }),
		keepChanges: (rootPath: string, changes: TReviewedChange[]) =>
			invoke<string[]>('keep_changes', { rootPath, changes }),
		undoChange: (rootPath: string, path: string) =>
			invoke<undefined>('undo_change', { rootPath, path }),
		revertChange: (rootPath: string, path: string) =>
			invoke<undefined>('revert_change', { rootPath, path }),
		readBlob: (rootPath: string, spec: string) =>
			invoke<string | null>('read_blob', { rootPath, spec }),
		saveVersion: (rootPath: string, paths: string[], message: string) =>
			invoke<undefined>('save_version', { rootPath, paths, message }),
		makeVersion: (rootPath: string, name: string | null, isOwnOnly: boolean) =>
			invoke<number>('make_version', { rootPath, name, isOwnOnly }),
		versionMessage: (rootPath: string) => invoke<string | null>('version_message', { rootPath }),
		versionOnClose: (rootPath: string | null) =>
			invoke<undefined>('version_on_close', { rootPath }),
		branches: (rootPath: string) => invoke<string[]>('branches', { rootPath }),
		switchBranch: (rootPath: string, branch: string) =>
			invoke<undefined>('switch_branch', { rootPath, branch }),
		versions: (rootPath: string, path: string | null) =>
			invoke<TVersion[]>('versions', { rootPath, path }),
		syncStatus: (rootPath: string) => invoke<TSyncStatus>('sync_status', { rootPath }),
		setRemote: (rootPath: string, url: string) =>
			invoke<undefined>('set_remote', { rootPath, url }),
		sync: (rootPath: string) => invoke<TSyncResult>('sync', { rootPath }),
		queryRows: (rootPath: string, query: TRowQuery) =>
			invoke<TRowPage>('query_rows', { rootPath, query }),
		search: (rootPath: string, text: string, limit: number) =>
			invoke<TSearchHit[]>('search', { rootPath, text, limit }),
		pageIcons: (rootPath: string) => invoke<Record<string, string>>('page_icons', { rootPath }),
		lastEdit: (rootPath: string, path: string) =>
			invoke<TLastEdit | null>('last_edit', { rootPath, path }),
		blockEdit: (rootPath: string, path: string, text: string, from: number, to: number) =>
			invoke<TLastEdit | null>('block_edit', { rootPath, path, text, from, to }),
		addFile: async (rootPath: string, folder: string, file: TAddedFile) => {
			if (!('source' in file)) {
				throw new Error('The app adds files the person picked in its file dialog');
			}
			return invoke<string>('copy_file', { rootPath, folder, source: file.source });
		},
		suggestions: (rootPath: string) => invoke<TChangeSet[]>('suggestions', { rootPath }),
		keepSuggestion: (rootPath: string, set: string, path: string) =>
			invoke<undefined>('keep_suggestion', { rootPath, set, path }),
		keepSuggestionOnTop: (rootPath: string, set: string, path: string) =>
			invoke<boolean>('keep_suggestion_on_top', { rootPath, set, path }),
		undoSuggestion: (rootPath: string, set: string, path: string) =>
			invoke<undefined>('undo_suggestion', { rootPath, set, path }),
		keepSuggestionPart: (rootPath: string, set: string, path: string, text: string) =>
			invoke<undefined>('keep_suggestion_part', { rootPath, set, path, text }),
		undoSuggestionPart: (rootPath: string, set: string, path: string, text: string) =>
			invoke<undefined>('undo_suggestion_part', { rootPath, set, path, text }),
		connectAgent: (rootPath: string) => invoke<TConnectResult>('connect_agent', { rootPath }),
		agentSetup: (rootPath: string) => invoke<TAgentSetup>('agent_setup', { rootPath }),
		importNotion: (rootPath: string, sourcePath: string) =>
			invoke<TImportSummary>('import_notion', { rootPath, sourcePath }),
		linkRow: (rootPath, folder, path, property, target, linked) =>
			invoke<string>('link_row', { rootPath, folder, path, property, target, linked })
	};
}
