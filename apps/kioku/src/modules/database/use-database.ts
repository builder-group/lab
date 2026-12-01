import { useCompute } from 'feature-react/state';
import React from 'react';
import { isoDay, tryOrTell } from '@/components';
import { DATABASE_FILE, type Row, type RowGroup, type RowPage, type RowQuery } from '@/environment';
import { errorMessage, MATCH_KINDS, rankMatch } from '@/lib';
import { baseName, joinPath, pageTitle, useWorkspace, type WorkspaceCx } from '../workspace';
import {
	allProperties,
	layoutView,
	toRowQuery,
	withViews,
	type TDatabaseSchema,
	type TProperty,
	type TView
} from './database';
import { rowWindow, type TRowWindow } from './row-window';

/**
 * The database at `folder` as Rust reads its database.yaml, `null` when the folder isn't a database. Read again
 * when a database.yaml changes, since the sides other databases add are part of it, and after each write from here.
 */
export function useDatabaseSchema(folder: string): TDatabaseSchemaState {
	const workspace = useWorkspace();
	const schemaPath = joinPath(folder, DATABASE_FILE);
	const exists = useCompute(workspace.$files, (files) => files.some((f) => f.path === schemaPath), [
		schemaPath
	]);
	// Its rows aren't part of it, but the folder moving or going is
	const { token: changed } = useChangesTo(
		(path) => isDatabaseFile(path) || path === folder || folder.startsWith(`${path}/`),
		false
	);
	// The schema read last time the database showed, so a view opened again shows its rows at once
	const [loaded, setLoaded] = React.useState<{ key: string; schema: TDatabaseSchema } | null>(() =>
		recall(workspace, `schema:${folder}`)
	);
	// Reads land in the order they were asked for, so an older read can't replace a newer one
	const readRef = React.useRef(0);
	const lastReadRef = React.useRef<Promise<void>>(Promise.resolve());

	/**
	 * Reads database.yaml again, resolving once the schema shows a read started no earlier than this call, so a
	 * caller that wrote the file sees its write. A read that a newer one replaced waits for that one.
	 */
	const reload = React.useCallback((): Promise<void> => {
		const read = ++readRef.current;
		const done = (async (): Promise<void> => {
			const schema = await workspace.readDatabase(folder).catch((error: unknown) => {
				console.error(error);
				return null;
			});
			if (read !== readRef.current) {
				await lastReadRef.current;
				return;
			}
			if (schema != null) {
				// Keeps the same object while nothing changed, so views don't query again
				const key = JSON.stringify(schema);
				const next = { key, schema };
				remember(workspace, `schema:${folder}`, next);
				setLoaded((current) => (current?.key === key ? current : next));
			}
		})();
		lastReadRef.current = done;
		return done;
	}, [workspace, folder]);

	React.useEffect(() => {
		if (exists) {
			void reload();
		}
	}, [reload, exists, changed]);

	const schema = exists && loaded?.schema.folder === folder ? loaded.schema : null;

	/** Writes views into database.yaml, keeping the rest of the file as written */
	const properties = schema?.properties;
	const shownViews = schema?.views;
	const saveViews = React.useCallback(
		async (views: TView[]): Promise<void> => {
			if (properties == null) {
				return;
			}
			const text = await workspace.read(schemaPath);
			const next = withViews(text, views, properties, shownViews);
			await workspace.write(schemaPath, next, text);
			await reload();
		},
		[workspace, schemaPath, properties, shownViews, reload]
	);

	/**
	 * Changes database.yaml's text, such as with the edits in schema-edit.ts. Rust refuses a write it couldn't read
	 * back (`pages::apply`), such as while the file changed outside Kioku; that is told, and the menus show the file
	 * as it is.
	 */
	const editSchema = React.useCallback(
		async (change: (text: string) => string): Promise<void> => {
			await tryOrTell("Couldn't change the database", async () => {
				const text = await workspace.read(schemaPath);
				await workspace.write(schemaPath, change(text), text);
			});
			await reload();
		},
		[workspace, schemaPath, reload]
	);

	return { schema, saveViews, editSchema, reload };
}

export interface TDatabaseSchemaState {
	schema: TDatabaseSchema | null;
	saveViews: (views: TView[]) => Promise<void>;
	editSchema: (change: (text: string) => string) => Promise<void>;
	/** Reads the database again, such as after a write elsewhere */
	reload: () => Promise<void>;
}

/**
 * Every database in the workspace by folder, as Rust reads them, for relation targets and embedded views. Read
 * again when databases come or go, and when a database.yaml changes.
 */
export function useDatabaseSchemas(): ReadonlyMap<string, TDatabaseSchema> {
	const workspace = useWorkspace();
	const paths = useCompute(
		workspace.$files,
		(files) =>
			files
				.filter(
					(f) => !f.isDir && (f.path === DATABASE_FILE || f.path.endsWith(`/${DATABASE_FILE}`))
				)
				.map((f) => f.path)
				.join('\n'),
		[]
	);
	const { token: changed } = useChangesTo(isDatabaseFile, false);
	const [schemas, setSchemas] = React.useState<{ key: string; map: Map<string, TDatabaseSchema> }>(
		() => ({ key: '', map: new Map() })
	);

	React.useEffect(() => {
		let isCurrent = true;
		void readSchemas(workspace, { paths, changed }).then((list) => {
			if (!isCurrent) {
				return;
			}
			const key = JSON.stringify(list);
			// Keeps the same map while nothing changed, so views don't query again
			setSchemas((current) =>
				current.key === key ? current : { key, map: new Map(list.map((d) => [d.folder, d])) }
			);
		});
		return () => {
			isCurrent = false;
		};
	}, [workspace, paths, changed]);

	return schemas.map;
}

/**
 * The last change on disk that `isTouched` says touches what a hook read, by a path it names: the app's own writes
 * and those Rust's watcher saw, or the polled change list without a watcher, see `WorkspaceCx.onFilesChanged`. With
 * `followsVersions`, a version counts too. A change counts a moment after it is told, so `settle` right after, such as
 * a view's reload after the write it waited for, reads it once rather than twice. `token` is the same for hooks told
 * of the same change, so reads they share, such as every database's schema, run once.
 */
function useChangesTo(
	isTouched: (path: string) => boolean,
	followsVersions: boolean
): { token: unknown; settle: () => void } {
	const workspace = useWorkspace();
	const [token, setToken] = React.useState<unknown>(null);
	const touchedRef = React.useRef(isTouched);
	const timerRef = React.useRef<number | undefined>(undefined);
	React.useEffect(() => {
		touchedRef.current = isTouched;
	});
	React.useEffect(() => {
		const tell = (change: unknown): void => {
			window.clearTimeout(timerRef.current);
			timerRef.current = window.setTimeout(() => setToken(change), SETTLE_MS);
		};
		const stopFiles = workspace.onFilesChanged((change) => {
			if (change.paths.some((path) => touchedRef.current(path))) {
				tell(change);
			}
		});
		const stopVersions = followsVersions
			? workspace.versions.$history.listen(({ value }) => tell(`version ${String(value)}`))
			: undefined;
		return () => {
			window.clearTimeout(timerRef.current);
			stopFiles();
			stopVersions?.();
		};
	}, [workspace, followsVersions]);
	const settle = React.useCallback(() => window.clearTimeout(timerRef.current), []);
	return { token, settle };
}

// How long a change waits to be read, for a reload that follows its write, see `useChangesTo`
const SETTLE_MS = 40;

/** Whether a change of `path`, a file or folder or `''` for every file, touches the folder `folder` */
function isAt(folder: string, path: string): boolean {
	return (
		path === '' || path === folder || path.startsWith(`${folder}/`) || folder.startsWith(`${path}/`)
	);
}

/** Whether a change of `path` can change a database.yaml, `''` naming every file */
function isDatabaseFile(path: string): boolean {
	return path === '' || path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`);
}

// The last read of every database by workspace, shared by the views showing at once, such as a dashboard's
// embedded ones, so a change reads them once rather than once per view
const schemaReads = new WeakMap<
	WorkspaceCx,
	{ cause: TSchemaReadCause; list: Promise<TDatabaseSchema[]> }
>();

interface TSchemaReadCause {
	paths: string;
	/** The last change of a database.yaml, see `useChangesTo` */
	changed: unknown;
}

function readSchemas(workspace: WorkspaceCx, cause: TSchemaReadCause): Promise<TDatabaseSchema[]> {
	const last = schemaReads.get(workspace);
	const isSame =
		last != null && last.cause.paths === cause.paths && last.cause.changed === cause.changed;
	if (isSame) {
		return last.list;
	}
	const list =
		cause.paths === ''
			? Promise.resolve([])
			: workspace.readDatabases().catch((error: unknown) => {
					console.error(error);
					return [];
				});
	schemaReads.set(workspace, { cause, list });
	return list;
}

/**
 * One page of rows from the index, queried again when a change on disk touches a database the last answer read,
 * see `RowPage.reads`, and after a version when it shows created or edited times. `reload` queries again and returns
 * the revision `revision` reaches once those rows show.
 */
export function useDatabaseRows(query: RowQuery | null): TDatabaseRowsState {
	const workspace = useWorkspace();
	const revisionRef = React.useRef(0);
	const [revision, setRevision] = React.useState(0);
	const key = query == null ? null : JSON.stringify(query);
	// The rows a view showed last time, so opening it again shows them at once, read again behind them
	const [page, setPage] = React.useState<{
		key: string;
		page: RowPage;
		error: string | null;
		revision: number;
	} | null>(() => {
		const known = key == null ? null : recall<RowPage>(workspace, `rows:${key}`);
		return key == null || known == null ? null : { key, page: known, error: null, revision: -1 };
	});
	// Until the first answer, every database counts as read
	const reads = page?.page.reads;
	const changed = useChangesTo(
		(path) => reads == null || reads.some((folder) => isAt(folder, path)),
		page?.page.readsVersions ?? true
	);

	React.useEffect(() => {
		if (key == null) {
			return;
		}
		let isCurrent = true;
		const asked = JSON.parse(key) as RowQuery;
		workspace
			.queryRows(asked)
			.then((result) => {
				rememberRows(workspace, result.rows);
				remember(workspace, `rows:${key}`, result);
				if (isCurrent) {
					setPage({ key, page: result, error: null, revision });
				}
			})
			.catch((error: unknown) => {
				// An empty result and the reason rather than a table stuck loading; the next change on disk queries again
				console.error(error);
				if (isCurrent) {
					setPage({
						key,
						page: {
							matching: 0,
							offset: 0,
							total: 0,
							rows: [],
							groups: null,
							reverse: [],
							reads: [asked.folder],
							readsVersions: false,
							totals: []
						},
						error: errorMessage(error),
						revision
					});
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, changed.token, revision]);

	const { settle } = changed;
	const reload = React.useCallback(() => {
		// A change told just before, such as the write this reload follows, is in the rows it reads
		settle();
		revisionRef.current += 1;
		setRevision(revisionRef.current);
		return revisionRef.current;
	}, [settle]);
	const shownQuery = React.useMemo(
		() => (page == null ? null : (JSON.parse(page.key) as RowQuery)),
		[page]
	);
	// While a new query runs, the rows of the last one stay, so the table doesn't flash empty
	return {
		page: page?.page ?? null,
		shownQuery,
		revision: page?.revision ?? -1,
		error: page?.key === key ? (page?.error ?? null) : null,
		isStale: page?.key !== key,
		reload
	};
}

// What databases showed last, their schemas, rows and boards' columns, by what was asked, so a view opened again
// shows them while it reads them again. Bounded, the oldest forgotten first.
const lastShown = new WeakMap<WorkspaceCx, Map<string, unknown>>();
const LAST_SHOWN = 40;

function recall<T>(workspace: WorkspaceCx, key: string): T | null {
	return (lastShown.get(workspace)?.get(key) as T | undefined) ?? null;
}

function remember(workspace: WorkspaceCx, key: string, value: unknown): void {
	let known = lastShown.get(workspace);
	if (known == null) {
		known = new Map();
		lastShown.set(workspace, known);
	}
	known.delete(key);
	known.set(key, value);
	for (const oldest of known.keys()) {
		if (known.size <= LAST_SHOWN) {
			break;
		}
		known.delete(oldest);
	}
}

// The values of the rows queried last, by path, so a row's page, such as in the peek, shows its computed values at
// once while its own query runs, rather than "Empty". Bounded, the oldest forgotten first.
const lastRows = new WeakMap<WorkspaceCx, Map<string, Row['properties']>>();
const LAST_ROWS = 2000;

function rememberRows(workspace: WorkspaceCx, rows: readonly Row[]): void {
	let byPath = lastRows.get(workspace);
	if (byPath == null) {
		byPath = new Map();
		lastRows.set(workspace, byPath);
	}
	for (const row of rows) {
		byPath.delete(row.path);
		byPath.set(row.path, row.properties);
	}
	for (const path of byPath.keys()) {
		if (byPath.size <= LAST_ROWS) {
			break;
		}
		byPath.delete(path);
	}
}

/** The values a query last fetched for the row at `path`, `null` when none has */
export function lastRowValues(workspace: WorkspaceCx, path: string): Row['properties'] | null {
	return lastRows.get(workspace)?.get(path) ?? null;
}

interface TDatabaseRowsState {
	page: RowPage | null;
	/** The query `page` answers, the last one until the current one's rows arrive */
	shownQuery: RowQuery | null;
	/** The count of `reload` calls when `page` was queried */
	revision: number;
	/** Why the last query failed, such as a filter the index can't read */
	error: string | null;
	isStale: boolean;
	reload: () => number;
}

// Rows a gallery shows at first, and "Load more" adds, on a database's page
export const PAGE_SIZE = 100;

// Rows a view embedded in a page shows before "Load more" while its block sets no `limit`, Notion's load limit, so
// a page with several big views opens fast
export const EMBED_ROWS = 10;

// The load limits Notion offers for a view in a page, "Show on first load"
export const EMBED_LIMITS = [10, 25, 50, 100] as const;

/**
 * The rows a view shows, with every property the database has, its own and the reverse sides other databases
 * add. A table or list shows every row but fetches only those around the part in view, which it tells with
 * `showRows`; a gallery fetches every row it shows. `firstRows` is how many show until "Load more", which adds as
 * many again, like Notion's load limit; `null` shows all of them, or `PAGE_SIZE` in a gallery. `thisPath` is the page showing the view. A board fetches its own
 * rows, by column, so here it only counts rows and groups.
 */
export function useViewRows(
	folder: string,
	schema: TDatabaseSchema | null,
	view: TView,
	thisPath: string | null = null,
	firstRows: number | null = null,
	search = ''
): TViewRowsState {
	const [cap, setCap] = React.useState<{ key: string; rows: number | null }>({
		key: '',
		rows: firstRows
	});
	const [inView, setInView] = React.useState<TRowWindow>(() => rowWindow(null, 0, 0));
	const properties = React.useMemo(() => (schema == null ? [] : allProperties(schema)), [schema]);
	const shown = React.useMemo(() => layoutView(view, properties), [view, properties]);
	// A different view, or another load limit, starts again from the first rows
	const capKey = `${String(firstRows)}:${JSON.stringify(view)}`;
	const isGallery = view.type === 'gallery';
	const isCounted = view.type === 'board';
	const step = firstRows ?? PAGE_SIZE;
	const rowCap = (cap.key === capKey ? cap.rows : firstRows) ?? (isGallery ? PAGE_SIZE : null);
	const fetched =
		rowCap != null && (isGallery || inView.offset >= rowCap)
			? { offset: 0, limit: rowCap }
			: inView;
	const windowLimit =
		rowCap == null ? fetched.limit : Math.min(fetched.limit, rowCap - fetched.offset);
	const limit = isCounted ? 0 : windowLimit;
	const offset = isCounted ? 0 : fetched.offset;
	const query = React.useMemo(
		() =>
			schema == null
				? null
				: {
						...toRowQuery(folder, { ...schema, properties }, shown, limit, thisPath, search),
						offset
					},
		[folder, schema, properties, shown, limit, thisPath, offset, search]
	);
	const { page, shownQuery, revision, error, reload } = useDatabaseRows(query);
	const showRows = React.useCallback(
		(start: number, end: number) => setInView((current) => rowWindow(current, start, end)),
		[]
	);
	const matching = page?.matching ?? 0;
	return {
		page,
		error,
		// Rows of another window are no reason to dim the view, only those of other filters or sorts
		isStale: !isSameView(shownQuery, query),
		revision,
		reload,
		properties,
		count: rowCap == null ? matching : Math.min(matching, rowCap),
		showRows,
		loadMore: () => setCap({ key: capKey, rows: (rowCap ?? matching) + step })
	};
}

interface TViewRowsState {
	page: RowPage | null;
	error: string | null;
	isStale: boolean;
	revision: number;
	reload: () => number;
	/** The database's properties, then the reverse sides other databases add */
	properties: TProperty[];
	/** Rows the view shows before "Load more", of which `page` holds those around the part in view */
	count: number;
	/** Tells which rows are in view, `end` exclusive, so the rows around them are fetched */
	showRows: (start: number, end: number) => void;
	loadMore: () => void;
}

function isSameView(a: RowQuery | null, b: RowQuery | null): boolean {
	if (a == null || b == null) {
		return a === b;
	}
	const rest = (q: RowQuery): string => JSON.stringify({ ...q, offset: 0, limit: 0 });
	return rest(a) === rest(b);
}

// Search results shown at once; more narrow down by typing
const SEARCH_RESULTS = 50;

// Rows a picker reads at once, so it searches by the titles it shows, as a big table holds them
const SEARCH_ROWS = 10_000;

/**
 * Rows of `folder` for relation pickers, by the title a table shows them with, such as "Monday, 30 November 2026"
 * for `2026-11-30`, newest first: by the database's first date property, else when they were edited or made. A
 * query keeps the rows whose shown title or file name it matches, the best match first, as every search field
 * matches (`rankMatch`).
 */
export function useRowSearch(folder: string | null, query: string): TFoundRow[] {
	const workspace = useWorkspace();
	const [rows, setRows] = React.useState<TFoundRow[]>([]);
	React.useEffect(() => {
		if (folder == null) {
			return;
		}
		let isCurrent = true;
		void (async () => {
			const schema = await workspace.readDatabase(folder).catch(() => null);
			const byType = (type: string): TProperty | undefined =>
				schema?.properties.find((p) => p.type === type);
			const newest = byType('date') ?? byType('edited') ?? byType('created');
			const page = await workspace.queryRows({
				folder,
				filters: [],
				sorts:
					newest != null
						? [
								{ property: newest.name, descending: true },
								{ property: null, descending: true }
							]
						: [{ property: null, descending: false }],
				groupBy: null,
				limit: SEARCH_ROWS,
				this: null,
				today: isoDay(new Date())
			});
			if (isCurrent) {
				setRows(page.rows.map((r) => ({ path: r.path, title: pageTitle(r.path) })));
			}
		})().catch(() => {});
		return () => {
			isCurrent = false;
		};
	}, [workspace, folder]);
	return React.useMemo(() => {
		const text = query.trim();
		if (text === '') {
			return rows.slice(0, SEARCH_RESULTS);
		}
		return rows
			.flatMap((row, at) => {
				const match = rankMatch(row.title, text) ?? rankMatch(baseName(row.path), text);
				return match != null ? [{ row, at, kind: MATCH_KINDS.indexOf(match.kind) }] : [];
			})
			// The better kind of match first, then the newest, so "29 November" lists this year's first
			.sort((a, b) => a.kind - b.kind || a.at - b.at)
			.slice(0, SEARCH_RESULTS)
			.map((found) => found.row);
	}, [rows, query]);
}

/** A row a picker found, with the title tables show it by */
export interface TFoundRow {
	path: string;
	title: string;
}

/**
 * Several pages of rows at once, such as a board's columns, queried again whenever `cause` changes: the view's
 * own counting query, which runs again when files change and after each write. `revision` is that query's, and
 * comes back with the pages it caused, so edits shown ahead of their write know when the rows hold them.
 */
export function useRowQueries(
	queries: readonly RowQuery[] | null,
	cause: unknown,
	revision: number
): { pages: RowPage[] | null; revision: number; isStale: boolean; error: string | null } {
	const workspace = useWorkspace();
	const key = queries == null ? null : JSON.stringify(queries);
	// A board's columns as they showed last time, so opening it again shows its cards at once
	const [result, setResult] = React.useState<{
		key: string;
		pages: RowPage[];
		revision: number;
		error: string | null;
	} | null>(() => {
		const known = key == null ? null : recall<RowPage[]>(workspace, `columns:${key}`);
		return key == null || known == null ? null : { key, pages: known, revision: -1, error: null };
	});

	React.useEffect(() => {
		if (key == null || cause == null) {
			return;
		}
		let isCurrent = true;
		const list = JSON.parse(key) as RowQuery[];
		Promise.all(list.map((q) => workspace.queryRows(q)))
			.then((pages) => {
				remember(workspace, `columns:${key}`, pages);
				if (isCurrent) {
					setResult({ key, pages, revision, error: null });
				}
			})
			.catch((error: unknown) => {
				console.error(error);
				if (isCurrent) {
					const message = errorMessage(error);
					setResult({ key, pages: [], revision, error: message });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, cause, revision]);

	// While new queries run, the last pages stay, so columns don't flash empty
	return {
		pages: result?.pages ?? null,
		revision: result?.revision ?? -1,
		isStale: result?.key !== key,
		error: result?.key === key ? (result?.error ?? null) : null
	};
}

export interface TRowSection {
	/** `null` when the view doesn't group */
	group: RowGroup | null;
	rows: Row[];
}

/** Splits rows into their groups: the index sends rows in group order and each group's count */
export function rowSections(page: RowPage): TRowSection[] {
	if (page.groups == null) {
		return [{ group: null, rows: page.rows }];
	}
	let start = 0;
	return page.groups.map((group) => {
		const rows = page.rows.slice(start, start + group.count);
		start += group.count;
		return { group, rows };
	});
}
