export interface TWorkspaceInfo {
	path: string;
	name: string;
	isNew: boolean;
	/** The name the person's versions are saved under, git's `user.name` */
	user: string;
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

/** An outside change as the person reviewed it: `id` is the blob they saw, `null` for a deletion */
export interface TReviewedChange {
	path: string;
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
	/** The files it changed, the first 100, each by the path it had in this version */
	files: TVersionFile[];
	/** How many files it changed, also those left out of `files` */
	fileCount: number;
}

export interface TVersionFile {
	path: string;
	state: TFileState;
	/** The path before, when this version renamed the file */
	from?: string;
}

export interface TSyncStatus {
	remote: string | null;
	/** Versions the remote doesn't have yet; without a remote, every version */
	ahead: number;
	behind: number;
	/** The branch versions are saved on, `null` on a detached HEAD */
	branch: string | null;
	/** `branch` is the main one: the remote's HEAD, else main or master. Also true when there's no telling. */
	isDefaultBranch: boolean;
}

export type TSyncResult =
	| { kind: 'synced'; pulled: boolean }
	| { kind: 'offline'; message: string }
	| { kind: 'conflict'; message: string }
	| { kind: 'failed'; message: string };

export type TFilterOp =
	| 'is'
	| 'is_not'
	| 'contains'
	| 'above'
	| 'below'
	| 'on_or_after'
	| 'on_or_before'
	| 'is_empty'
	| 'is_not_empty'
	| 'in_group'
	| 'within';

/** A condition, or `any` / `all` of nested filters. `property: null` is the page title. */
export type TQueryFilter =
	| { property: string | null; op: TFilterOp; value: unknown }
	| { any: TQueryFilter[] }
	| { all: TQueryFilter[] };

/** Rows of one database, filtered, sorted and grouped by the index. See src-tauri/src/query.rs */
export interface TRowQuery {
	folder: string;
	/** Rows must match every item */
	filters: TQueryFilter[];
	/** `property: null` is the page title */
	sorts: { property: string | null; descending: boolean }[];
	groupBy: { property: string | null; hideEmpty: boolean } | null;
	/** Rows skipped before the first returned, 0 when left out */
	offset?: number;
	limit: number;
	/** The page showing the view, which `contains: this` means */
	this: string | null;
	/** `YYYY-MM-DD` in the person's time zone, for relative dates such as `this_week` */
	today: string;
}

export interface TRow {
	path: string;
	title: string;
	/** Frontmatter values, with relations as `{ path, title }` lists and computed values added */
	properties: Record<string, unknown>;
}

export interface TRowGroup {
	/** `null` for rows without a value */
	value: unknown;
	count: number;
}

export interface TRowPage {
	/** Rows matching the filters, of which `rows` holds `limit` from `offset` on */
	matching: number;
	/** Where `rows` starts among all matching rows */
	offset: number;
	/** Rows in the database before filtering */
	total: number;
	/** In group order when the query groups, then in sort order */
	rows: TRow[];
	/** Groups in option order with their matching rows, when the query groups */
	groups?: TRowGroup[] | null;
	/** Properties other databases add to this one with `reverse:` */
	reverse?: string[];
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
	/** Why, from the first suggestion for the file */
	reason: string;
	/** Reasons for single edits, and for later suggestions that built on the first */
	notes?: TSuggestionNote[];
	status: 'pending' | 'kept' | 'undone';
	partlyKept: boolean;
	/** The change set whose pending suggestion this one built on, so `base` is that suggestion's text */
	buildsOn?: string;
}

/** A reason for part of a suggestion; `find` and `replace` are its edit's texts, missing for the whole file */
export interface TSuggestionNote {
	find?: string;
	replace?: string;
	reason: string;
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

/** What an import from Notion made. See src-tauri/src/import/mod.rs */
export interface TImportSummary {
	/** The report page */
	report: string;
	pages: number;
	databases: number;
	rows: number;
	relationLinks: number;
	unresolvedRelationLinks: number;
	pageLinks: number;
	unresolvedPageLinks: number;
	views: number;
	missingViews: number;
	attachments: number;
	skipped: number;
	seconds: number;
}

/** Sent as `import-progress` events while an import runs */
export interface TImportProgress {
	phase: string;
	done: number;
	total: number;
}

/** When a page last changed and who changed it. See `last_edit` in src-tauri/src/commands.rs */
export interface TLastEdit {
	/** Unix seconds */
	time: number;
	/** The agents whose suggestions made the edit, empty when it was the person's */
	agents: string[];
	/** The name the version was saved under, `null` for unsaved changes, which are this person's */
	author: string | null;
	/** The page has changes that aren't in a version yet */
	isUnsaved: boolean;
}

/** An image to add to a workspace: a file picked in the app's dialog, or its bytes in the browser */
export type TAddedFile = { source: string } | { name: string; bytes: Uint8Array };

/** What the app needs from its host: files on disk and git. See src-tauri/src/commands.rs */
export interface THost {
	launchWorkspace: () => Promise<string | null>;
	openWorkspace: (path: string) => Promise<TWorkspaceInfo>;
	listFiles: (rootPath: string) => Promise<TFileEntry[]>;
	/** A URL that loads an image or other media file of a workspace the app opened, for `<img src>` */
	mediaUrl: (rootPath: string, path: string) => string;
	readText: (rootPath: string, path: string) => Promise<string>;
	writeText: (rootPath: string, path: string, content: string) => Promise<void>;
	removePath: (rootPath: string, path: string) => Promise<void>;
	renamePath: (rootPath: string, from: string, to: string) => Promise<void>;
	changes: (rootPath: string) => Promise<TChange[]>;
	/** Keeps each change whose file is still what was reviewed, and returns the paths that changed since */
	keepChanges: (rootPath: string, changes: TReviewedChange[]) => Promise<string[]>;
	undoChange: (rootPath: string, path: string) => Promise<void>;
	/** Puts a file back to its last version byte for byte, or removes it when it is new */
	revertChange: (rootPath: string, path: string) => Promise<void>;
	readBlob: (rootPath: string, spec: string) => Promise<string | null>;
	saveVersion: (rootPath: string, paths: string[], message: string) => Promise<void>;
	/**
	 * Saves everything of the person's not in a version yet: their own edits, then kept agent suggestions as a
	 * version of their own, unless `isOwnOnly`. Outside changes stay out. Resolves to how many versions it saved.
	 */
	makeVersion: (rootPath: string, name: string | null, isOwnOnly: boolean) => Promise<number>;
	/** The message the person's own edits not in a version yet would get, `null` without any */
	versionMessage: (rootPath: string) => Promise<string | null>;
	/** The workspace whose edits become a version when the window closes or the app quits, `null` for none */
	versionOnClose: (rootPath: string | null) => Promise<void>;
	branches: (rootPath: string) => Promise<string[]>;
	/** Refused while edits of the person's aren't in a version */
	switchBranch: (rootPath: string, branch: string) => Promise<void>;
	versions: (rootPath: string, path: string | null) => Promise<TVersion[]>;
	syncStatus: (rootPath: string) => Promise<TSyncStatus>;
	setRemote: (rootPath: string, url: string) => Promise<void>;
	sync: (rootPath: string) => Promise<TSyncResult>;
	queryRows: (rootPath: string, query: TRowQuery) => Promise<TRowPage>;
	search: (rootPath: string, text: string, limit: number) => Promise<TSearchHit[]>;
	/** Icons by path: pages from `icon:` in their frontmatter, databases by folder from `database.yaml` */
	pageIcons: (rootPath: string) => Promise<Record<string, string>>;
	/** `null` for a page with neither unsaved changes nor versions */
	lastEdit: (rootPath: string, path: string) => Promise<TLastEdit | null>;
	/**
	 * When lines `from` to `to` of a page, counted from 1, last changed and who changed them, with `text` as the
	 * page's text in the editor now
	 */
	blockEdit: (
		rootPath: string,
		path: string,
		text: string,
		from: number,
		to: number
	) => Promise<TLastEdit | null>;
	/** Adds an image to `folder` under a free name and returns its path */
	addFile: (rootPath: string, folder: string, file: TAddedFile) => Promise<string>;
	suggestions: (rootPath: string) => Promise<TChangeSet[]>;
	keepSuggestion: (rootPath: string, set: string, path: string) => Promise<void>;
	/**
	 * Keeps a suggestion merged again against the file as it is now. `false` when it changes the same lines as
	 * the file's newer text: then it isn't written and shows against the current file for review.
	 */
	keepSuggestionOnTop: (rootPath: string, set: string, path: string) => Promise<boolean>;
	undoSuggestion: (rootPath: string, set: string, path: string) => Promise<void>;
	/** Keeps one part of an edit: `text` is the base with only that part applied */
	keepSuggestionPart: (rootPath: string, set: string, path: string, text: string) => Promise<void>;
	/** Undoes one part of an edit: `text` is the suggestion without that part */
	undoSuggestionPart: (rootPath: string, set: string, path: string, text: string) => Promise<void>;
	connectAgent: (rootPath: string) => Promise<TConnectResult>;
	agentSetup: (rootPath: string) => Promise<TAgentSetup>;
	/** Imports a Notion export zip or folder and saves it as one version */
	importNotion: (rootPath: string, sourcePath: string) => Promise<TImportSummary>;
	/**
	 * Links or unlinks two rows through `property` of `folder`'s database and returns the file written.
	 * On a reverse property the link is written in `target`, the row that holds the relation.
	 */
	linkRow: (
		rootPath: string,
		folder: string,
		path: string,
		property: string,
		target: string,
		linked: boolean
	) => Promise<string>;
}
