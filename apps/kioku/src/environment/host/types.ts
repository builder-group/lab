export interface TWorkspaceInfo {
	path: string;
	name: string;
	isNew: boolean;
}

export interface TFileEntry {
	path: string;
	isDir: boolean;
}

export type TFileState = 'added' | 'modified' | 'deleted';
export type TChangeOrigin = 'you' | 'outside';

export interface TChange {
	path: string;
	state: TFileState;
	origin: TChangeOrigin;
	/** Blob spec of the content before the change, `null` when the file is new */
	base: string | null;
	/** Blob id of the content on disk now, `null` when the file was deleted */
	id: string | null;
}

export interface TVersion {
	id: string;
	message: string;
	author: string;
	/** Unix seconds */
	time: number;
	/** Agents whose suggestions were kept in this version */
	agents: string[];
}

export interface TSyncStatus {
	remote: string | null;
	ahead: number;
	behind: number;
}

export type TSyncResult =
	| { kind: 'synced'; pulled: boolean }
	| { kind: 'offline'; message: string }
	| { kind: 'conflict'; message: string }
	| { kind: 'failed'; message: string };

export type TFilterOp =
	'is' | 'is_not' | 'contains' | 'above' | 'below' | 'is_empty' | 'is_not_empty';

/** Rows of one database, filtered and sorted by the index. See src-tauri/src/index.rs */
export interface TRowQuery {
	folder: string;
	/** `property: null` is the page title */
	filters: { property: string | null; op: TFilterOp; value: unknown }[];
	sorts: { property: string | null; descending: boolean; options: string[] | null }[];
	limit: number;
}

export interface TRow {
	path: string;
	title: string;
	properties: Record<string, unknown>;
}

export interface TRowPage {
	/** Rows matching the filters, of which `rows` holds the first `limit` */
	matching: number;
	/** Rows in the database before filtering */
	total: number;
	rows: TRow[];
}

export interface TSearchHit {
	path: string;
	title: string;
	/** Text around the match, with matched words between `\u0002` and `\u0003` */
	snippet: string;
}

export type TSuggestionOperation = 'edit' | 'create' | 'rename' | 'delete';

/** One file in an agent's change set. See src-tauri/src/changes.rs */
export interface TFileSuggestion {
	path: string;
	operation: TSuggestionOperation;
	/** Blob id of the content the agent changed, `null` for a new page */
	base: string | null;
	/** Blob id of the suggested content, `null` for a delete */
	proposed: string | null;
	/** The new path of a rename */
	to?: string;
	reason: string;
	status: 'pending' | 'kept' | 'undone';
	partlyKept: boolean;
}

/** An agent session's suggestions */
export interface TChangeSet {
	id: string;
	agent: string;
	session: string;
	title: string;
	created: number;
	updated: number;
	files: TFileSuggestion[];
}

export interface TAgentSetup {
	/** The command for Claude Code */
	command: string;
	/** The `mcpServers` entry for the Claude desktop app and other MCP clients */
	json: string;
}

export type TConnectResult = { kind: 'connected' } | { kind: 'notFound'; setup: TAgentSetup };

/** What the app needs from its host: files on disk and git. See src-tauri/src/commands.rs */
export interface THost {
	launchWorkspace: () => Promise<string | null>;
	openWorkspace: (path: string) => Promise<TWorkspaceInfo>;
	listFiles: (rootPath: string) => Promise<TFileEntry[]>;
	readText: (rootPath: string, path: string) => Promise<string>;
	writeText: (rootPath: string, path: string, content: string) => Promise<void>;
	removePath: (rootPath: string, path: string) => Promise<void>;
	renamePath: (rootPath: string, from: string, to: string) => Promise<void>;
	changes: (rootPath: string) => Promise<TChange[]>;
	keepChanges: (rootPath: string, paths: string[]) => Promise<void>;
	undoChange: (rootPath: string, path: string) => Promise<void>;
	readBlob: (rootPath: string, spec: string) => Promise<string | null>;
	saveVersion: (rootPath: string, paths: string[], message: string) => Promise<void>;
	versions: (rootPath: string, path: string | null) => Promise<TVersion[]>;
	syncStatus: (rootPath: string) => Promise<TSyncStatus>;
	setRemote: (rootPath: string, url: string) => Promise<void>;
	sync: (rootPath: string) => Promise<TSyncResult>;
	queryRows: (rootPath: string, query: TRowQuery) => Promise<TRowPage>;
	search: (rootPath: string, text: string, limit: number) => Promise<TSearchHit[]>;
	suggestions: (rootPath: string) => Promise<TChangeSet[]>;
	keepSuggestion: (rootPath: string, set: string, path: string) => Promise<void>;
	undoSuggestion: (rootPath: string, set: string, path: string) => Promise<void>;
	/** Keeps one part of an edit: `text` is the base with only that part applied */
	keepSuggestionPart: (rootPath: string, set: string, path: string, text: string) => Promise<void>;
	/** Undoes one part of an edit: `text` is the suggestion without that part */
	undoSuggestionPart: (rootPath: string, set: string, path: string, text: string) => Promise<void>;
	connectAgent: (rootPath: string) => Promise<TConnectResult>;
	agentSetup: (rootPath: string) => Promise<TAgentSetup>;
}
