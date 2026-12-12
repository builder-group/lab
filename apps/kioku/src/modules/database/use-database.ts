import { useCompute } from 'feature-react/state';
import React from 'react';
import { tryOrTell } from '@/components';
import {
	commands,
	DATABASE_FILE,
	type DatabaseEdit,
	type DatabaseEdited,
	type Row,
	type RowGroup,
	type RowPage,
	type RowQuery
} from '@/environment';
import { usePaneShown } from '@/hooks';
import { errorMessage, isoDay, MATCH_KINDS, rankMatch, watchBusy } from '@/lib';
import { baseName, joinPath, useWorkspace, type WorkspaceCx } from '../workspace';
import type { TDatabaseSchema, TProperty } from './database';
import { recall, recallSchema, remember, rememberSchema, type TKnownSchema } from './last-shown';

/**
 * The database at `folder` as Rust reads its database.yaml, `null` when the folder isn't a database. Read again
 * when a database.yaml changes, since the sides other databases add are part of it, and after each write from here.
 */
export function useDatabaseSchema(folder: string): TDatabaseSchemaState {
	const workspace = useWorkspace();
	const schemaPath = joinPath(folder, DATABASE_FILE);
	const exists = useCompute(workspace.tree.$files, () => workspace.tree.entry(schemaPath) != null, [
		schemaPath
	]);
	// Its rows aren't part of it, but the folder moving or going is
	const { token: changed } = useChangesTo(
		(path) => isDatabaseFile(path) || path === folder || folder.startsWith(`${path}/`),
		false
	);
	// The schema read last time the database showed, so a view opened again shows its rows at once
	const [loaded, setLoaded] = React.useState<TKnownSchema | null>(() =>
		recallSchema(workspace, folder)
	);
	// Why the last read failed, for the folder it read
	const [failed, setFailed] = React.useState<{ folder: string; error: string } | null>(null);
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
			let error: string | null = null;
			const schema = await commands
				.readDatabase(workspace.root, folder)
				.catch((reason: unknown) => {
					console.error(reason);
					error = errorMessage(reason);
					return null;
				});
			if (read !== readRef.current) {
				await lastReadRef.current;
				return;
			}
			setFailed(error == null ? null : { folder, error });
			if (schema != null) {
				// Keeps the same object while nothing changed, so views don't query again
				const next = rememberSchema(workspace, folder, schema);
				setLoaded((current) => (current?.key === next.key ? current : next));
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

	// A schema read ahead, or by another view of the database, shows while this hook reads its own, also once its folder
	// is named after it started, such as a view block's whose name was on its way
	const known = loaded?.schema.folder === folder ? loaded : recallSchema(workspace, folder);
	const schema = exists && known?.schema.folder === folder ? known.schema : null;

	/** Sends an edit of database.yaml to Rust and reads the database again; a refused one throws */
	const edit = React.useCallback(
		async (change: DatabaseEdit): Promise<DatabaseEdited> => {
			try {
				return await workspace.databases.edit(folder, change);
			} finally {
				await reload();
			}
		},
		[workspace, folder, reload]
	);

	/**
	 * `edit`, telling a refusal, such as of a file whose YAML doesn't read, so the menus show the file as it is.
	 * Answers what the edit did, `null` when it was refused.
	 */
	const editSchema = React.useCallback(
		async (change: DatabaseEdit): Promise<DatabaseEdited | null> => {
			let edited: DatabaseEdited | null = null;
			await tryOrTell("Couldn't change the database", async () => {
				edited = await edit(change);
			});
			return edited;
		},
		[edit]
	);

	const error = failed?.folder === folder ? failed.error : null;
	return { schema, error, edit, editSchema, reload };
}

export interface TDatabaseSchemaState {
	schema: TDatabaseSchema | null;
	/** Why the last read failed, such as a file that can't be read */
	error: string | null;
	/** Changes database.yaml through Rust and reads it again, throwing a refusal */
	edit: (edit: DatabaseEdit) => Promise<DatabaseEdited>;
	/** `edit`, telling a refusal, which answers `null` */
	editSchema: (edit: DatabaseEdit) => Promise<DatabaseEdited | null>;
	/** Reads the database again, such as after a write elsewhere */
	reload: () => Promise<void>;
}

/**
 * Every database in the workspace by folder, as Rust reads them, for relation targets and view blocks. Read
 * again when databases come or go, and when a database.yaml changes.
 */
export function useDatabaseSchemas(): ReadonlyMap<string, TDatabaseSchema> {
	const workspace = useWorkspace();
	const paths = useCompute(
		workspace.tree.$files,
		(files) =>
			files
				.filter((f) => f.kind === 'database')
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
 * The folders of the databases `names` name, as view blocks' `database:` name them, through Rust's one reading
 * (`commands.findDatabases`): a folder's path, or a folder's name only one database has, compared as names.
 * Each name maps to its folder or `null` for none; the map is `null` until the first answer, and while asking failed,
 * which `error` says why. Read again when `schemas`, `useDatabaseSchemas`' map, changes, since a title or a new
 * database changes what a name names.
 */
export function useDatabaseFolders(
	names: readonly (string | null | undefined)[],
	schemas: ReadonlyMap<string, TDatabaseSchema>
): { folders: ReadonlyMap<string, string | null> | null; error: string | null } {
	const workspace = useWorkspace();
	const key = JSON.stringify([...new Set(names.filter((name) => name != null))].sort());
	const [found, setFound] = React.useState<{
		key: string;
		schemas: ReadonlyMap<string, TDatabaseSchema>;
		folders: ReadonlyMap<string, string | null> | null;
		error: string | null;
	} | null>(null);

	React.useEffect(() => {
		let isCurrent = true;
		const asked = JSON.parse(key) as string[];
		void commands
			.findDatabases(workspace.root, asked)
			.then(
				(folders) => ({
					folders: new Map(asked.map((name, i) => [name, folders[i] ?? null])),
					error: null
				}),
				(error: unknown) => {
					console.error(error);
					return { folders: null, error: errorMessage(error) };
				}
			)
			.then((answer) => {
				if (isCurrent) {
					setFound({ key, schemas, ...answer });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, schemas]);

	// An answer for other names is no answer; one from before the databases changed still is, until the next
	return found?.key === key ? found : { folders: null, error: null };
}

/**
 * The last change on disk that `isTouched` says touches what a hook read, by a path it names: the app's own writes
 * and those Rust's watcher saw, or the polled change list without a watcher, see `WorkspaceCx.onFilesChanged`. With
 * `followsVersions`, a version counts too. A change counts a moment after it is told, so `settle` right after, such as
 * a view's reload after the write it waited for, reads it once rather than twice. `token` is the same for hooks told
 * of the same change, so reads they share, such as every database's schema, run once. In a tab kept hidden, the last
 * change counts once the tab shows again, so a hidden view reads nothing for the screen.
 */
function useChangesTo(
	isTouched: (path: string) => boolean,
	followsVersions: boolean
): { token: unknown; settle: () => void } {
	const workspace = useWorkspace();
	const [token, setToken] = React.useState<unknown>(null);
	const touchedRef = React.useRef(isTouched);
	const followsVersionsRef = React.useRef(followsVersions);
	const timerRef = React.useRef<number | undefined>(undefined);
	const shown = usePaneShown();
	React.useEffect(() => {
		touchedRef.current = isTouched;
		followsVersionsRef.current = followsVersions;
	});
	// Subscribed for the hook's life, so an answer that changes what it follows, such as a view's first, which says
	// whether it reads versions, keeps a change told while it was on its way
	React.useEffect(() => {
		// The last change told while the pane is hidden, read once it shows
		let waiting: { change: unknown } | null = null;
		const tell = (change: unknown): void => {
			window.clearTimeout(timerRef.current);
			if (!shown.get()) {
				waiting = { change };
				return;
			}
			timerRef.current = window.setTimeout(() => {
				timerRef.current = undefined;
				setToken(change);
			}, SETTLE_MS);
		};
		const stopFiles = workspace.onFilesChanged((change) => {
			if (change.paths.some((path) => touchedRef.current(path))) {
				tell(change);
			}
		});
		const stopVersions = workspace.versions.$history.listen(({ value }) => {
			if (followsVersionsRef.current) {
				tell(`version ${String(value)}`);
			}
		});
		const stopShown = shown.listen(({ value }) => {
			if (value && waiting != null) {
				setToken(waiting.change);
				waiting = null;
			}
		});
		return () => {
			window.clearTimeout(timerRef.current);
			stopFiles();
			stopVersions();
			stopShown();
		};
	}, [workspace, shown]);
	// A change waiting to be read counts as on its way, for the e2e tests' `whenIdle`
	React.useEffect(() => watchBusy('a change for a database', () => timerRef.current != null), []);
	const settle = React.useCallback(() => {
		window.clearTimeout(timerRef.current);
		timerRef.current = undefined;
	}, []);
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
// view blocks, so a change reads them once rather than once per view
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
			: commands.readDatabases(workspace.root).catch((error: unknown) => {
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
		const known = key == null ? null : recall<RowPage>(workspace, rowsKey(key));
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
		commands
			.queryRows(workspace.root, asked)
			.then((result) => {
				rememberRowPage(workspace, asked, result);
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

/**
 * Keeps `page` as what `query` read last, which `useDatabaseRows` shows at once for the same query, such as rows read
 * ahead of a view showing, with its rows' values for `lastRowValues`
 */
export function rememberRowPage(workspace: WorkspaceCx, query: RowQuery, page: RowPage): void {
	rememberRows(workspace, page.rows);
	remember(workspace, rowsKey(JSON.stringify(query)), page);
}

function rowsKey(query: string): string {
	return `rows:${query}`;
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

// Search results shown at once; more narrow down by typing
const SEARCH_RESULTS = 50;

// Rows a picker reads at once, so it searches by the titles it shows, as a big table holds them
const SEARCH_ROWS = 10_000;

/**
 * Rows of `folder` a relation can link, by the title a table shows them with, such as "Today" for today's
 * `2026-11-30`, newest first: by the database's first date property, else when they were edited or made
 */
export async function readFoundRows(workspace: WorkspaceCx, folder: string): Promise<TFoundRow[]> {
	const schema = await commands.readDatabase(workspace.root, folder).catch(() => null);
	const byType = (type: string): TProperty | undefined =>
		schema?.properties.find((p) => p.type === type);
	const newest = byType('date') ?? byType('edited') ?? byType('created');
	const page = await commands.queryRows(workspace.root, {
		folder,
		filters: [],
		sorts:
			newest != null
				? [
						{ property: newest.name, direction: 'descending' },
						{ property: null, direction: 'descending' }
					]
				: [{ property: null, direction: 'ascending' }],
		groupBy: null,
		limit: SEARCH_ROWS,
		this: null,
		today: isoDay(new Date())
	});
	return page.rows.map((r) => ({ path: r.path, title: workspace.tree.pageTitle(r.path) }));
}

/**
 * Rows of `folder` for relation pickers, see `readFoundRows`. A query keeps the rows whose shown title or file name it matches, the best match first, as every search field
 * matches (`rankMatch`). `null` until the rows first arrive, so a picker never says it found nothing before it looked.
 */
export function useRowSearch(folder: string | null, query: string): TFoundRow[] | null {
	const workspace = useWorkspace();
	const [read, setRead] = React.useState<{ folder: string; rows: TFoundRow[] } | null>(null);
	React.useEffect(() => {
		if (folder == null) {
			return;
		}
		let isCurrent = true;
		void (async () => {
			const rows = await readFoundRows(workspace, folder);
			if (isCurrent) {
				setRead({ folder, rows });
			}
		})().catch(() => {});
		return () => {
			isCurrent = false;
		};
	}, [workspace, folder]);
	const rows = read != null && read.folder === folder ? read.rows : null;
	return React.useMemo(() => {
		if (rows == null) {
			return null;
		}
		const text = query.trim();
		if (text === '') {
			return rows.slice(0, SEARCH_RESULTS);
		}
		return (
			rows
				.flatMap((row, at) => {
					const match = rankMatch(row.title, text) ?? rankMatch(baseName(row.path), text);
					return match != null ? [{ row, at, kind: MATCH_KINDS.indexOf(match.kind) }] : [];
				})
				// The better kind of match first, then the newest, so "November 29" lists this year's first
				.sort((a, b) => a.kind - b.kind || a.at - b.at)
				.slice(0, SEARCH_RESULTS)
				.map((found) => found.row)
		);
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
		// In one call, so a board's columns, which differ only in their window, sort the rows once
		commands
			.queryRowsMany(workspace.root, list)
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
