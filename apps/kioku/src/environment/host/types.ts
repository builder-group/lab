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
	| 'is'
	| 'is_not'
	| 'contains'
	| 'above'
	| 'below'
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
	/** Rows matching the filters, of which `rows` holds the first `limit` */
	matching: number;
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
