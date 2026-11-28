import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import type { Row, RowGroup, RowPage, RowQuery } from '@/environment';
import { joinPath, parentPath, tryOrTell, useWorkspace, type WorkspaceCx } from '../workspace';
import { DATABASE_FILE } from '../workspace/tree';
import {
	localDate,
	parseSchema,
	reverseProperties,
	toRowQuery,
	withViews,
	type TDatabaseSchema,
	type TProperty,
	type TView
} from './database';
import { rowWindow, type TRowWindow } from './row-window';
import { refuseOutsideChanges } from './rows';

/** Schema of the database at `folder`, `null` when the folder isn't a database */
export function useDatabaseSchema(folder: string): TDatabaseSchemaState {
	const workspace = useWorkspace();
	const schemaPath = joinPath(folder, DATABASE_FILE);
	const exists = useCompute(workspace.$files, (files) => files.some((f) => f.path === schemaPath), [
		schemaPath
	]);
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const [loaded, setLoaded] = React.useState<{ path: string; text: string } | null>(null);

	React.useEffect(() => {
		if (!exists) {
			return;
		}
		let isCurrent = true;
		void workspace.read(schemaPath).then((text) => {
			if (isCurrent) {
				setLoaded({ path: schemaPath, text });
			}
		});
		return () => {
			isCurrent = false;
		};
	}, [workspace, schemaPath, exists, changes, diskRevision]);

	const text = exists && loaded?.path === schemaPath ? loaded.text : null;
	const schema = React.useMemo(() => (text == null ? null : parseSchema(text)), [text]);

	/** Writes views into database.yaml, keeping the rest of the file as written */
	const properties = schema?.properties;
	const saveViews = React.useCallback(
		async (views: TView[]): Promise<void> => {
			if (properties == null) {
				return;
			}
			const text = await workspace.read(schemaPath);
			const next = withViews(text, views, properties);
			await workspace.write(schemaPath, next, text);
			setLoaded({ path: schemaPath, text: next });
			await workspace.versions.refresh();
		},
		[workspace, schemaPath, properties]
	);

	/**
	 * Changes database.yaml's text, such as with the edits in schema-edit.ts. A refused write, such as while the
	 * file changed outside Kioku, is told, and the menus show the file as it is.
	 */
	const editSchema = React.useCallback(
		async (change: (text: string) => string): Promise<void> => {
			const isSaved = await tryOrTell("Couldn't change the database", async () => {
				refuseOutsideChanges(workspace, [schemaPath]);
				const text = await workspace.read(schemaPath);
				const next = change(text);
				await workspace.write(schemaPath, next, text);
				setLoaded({ path: schemaPath, text: next });
			});
			if (!isSaved) {
				const text = await workspace.read(schemaPath).catch(() => null);
				if (text != null) {
					setLoaded({ path: schemaPath, text });
				}
			}
			await workspace.versions.refresh();
		},
		[workspace, schemaPath]
	);

	return { schema, saveViews, editSchema };
}

interface TDatabaseSchemaState {
	schema: TDatabaseSchema | null;
	saveViews: (views: TView[]) => Promise<void>;
	editSchema: (change: (text: string) => string) => Promise<void>;
}

/**
 * Every database in the workspace by folder, for relation targets and the reverse sides other databases add.
 * Read again when files change, like a single schema.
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
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const [schemas, setSchemas] = React.useState<{ key: string; map: Map<string, TDatabaseSchema> }>(
		() => ({ key: '', map: new Map() })
	);

	React.useEffect(() => {
		let isCurrent = true;
		void readSchemas(workspace, { paths, changes, diskRevision }).then((entries) => {
			if (!isCurrent) {
				return;
			}
			const key = JSON.stringify(entries);
			// Keeps the same map while nothing changed, so views don't query again
			setSchemas((current) => (current.key === key ? current : { key, map: new Map(entries) }));
		});
		return () => {
			isCurrent = false;
		};
	}, [workspace, paths, changes, diskRevision]);

	return schemas.map;
}

// The last read of every database.yaml by workspace, shared by the views showing at once, such as a dashboard's
// embedded ones, so a change reads the files once rather than once per view
const schemaReads = new WeakMap<
	WorkspaceCx,
	{ cause: TSchemaReadCause; entries: Promise<(readonly [string, TDatabaseSchema])[]> }
>();

interface TSchemaReadCause {
	paths: string;
	changes: unknown;
	diskRevision: number;
}

function readSchemas(
	workspace: WorkspaceCx,
	cause: TSchemaReadCause
): Promise<(readonly [string, TDatabaseSchema])[]> {
	const last = schemaReads.get(workspace);
	const isSame =
		last != null &&
		last.cause.paths === cause.paths &&
		last.cause.changes === cause.changes &&
		last.cause.diskRevision === cause.diskRevision;
	if (isSame) {
		return last.entries;
	}
	const list = cause.paths === '' ? [] : cause.paths.split('\n');
	const entries = Promise.all(
		list.map(async (path) => {
			const text = await workspace.read(path).catch(() => '');
			return [parentPath(path), parseSchema(text)] as const;
		})
	);
	schemaReads.set(workspace, { cause, entries });
	return entries;
}

/**
 * One page of rows from the index, queried again when files change on disk. `reload` queries again and returns
 * the revision `revision` reaches once those rows show.
 */
export function useDatabaseRows(query: RowQuery | null): TDatabaseRowsState {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const revisionRef = React.useRef(0);
	const [revision, setRevision] = React.useState(0);
	const [page, setPage] = React.useState<{
		key: string;
		page: RowPage;
		error: string | null;
		revision: number;
	} | null>(null);
	const key = query == null ? null : JSON.stringify(query);

	React.useEffect(() => {
		if (key == null) {
			return;
		}
		let isCurrent = true;
		workspace
			.queryRows(JSON.parse(key) as RowQuery)
			.then((result) => {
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
						page: { matching: 0, offset: 0, total: 0, rows: [], groups: null, reverse: [] },
						error: error instanceof Error ? error.message : String(error),
						revision
					});
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, changes, diskRevision, revision]);

	const reload = React.useCallback(() => {
		revisionRef.current += 1;
		setRevision(revisionRef.current);
		return revisionRef.current;
	}, []);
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

// Rows "Load more" adds, and the rows a gallery shows at first
export const PAGE_SIZE = 100;

// Rows a view embedded in a page shows before "Load more", like Notion's load limit, so a page with several
// big views opens fast
export const EMBED_ROWS = 25;

/**
 * The rows a view shows, with every property the database has, its own and the reverse sides other databases
 * add. A table or list shows every row but fetches only those around the part in view, which it tells with
 * `showRows`; a gallery fetches every row it shows. `firstRows` is how many show until "Load more", `null` for
 * all of them, or `PAGE_SIZE` in a gallery. `thisPath` is the page showing the view.
 */
export function useViewRows(
	folder: string,
	schema: TDatabaseSchema | null,
	schemas: ReadonlyMap<string, TDatabaseSchema>,
	view: TView,
	thisPath: string | null = null,
	firstRows: number | null = null
): TViewRowsState {
	const [cap, setCap] = React.useState<{ view: string; rows: number | null }>({
		view: '',
		rows: firstRows
	});
	const [inView, setInView] = React.useState<TRowWindow>(() => rowWindow(null, 0, 0));
	const properties = React.useMemo(
		() => (schema == null ? [] : [...schema.properties, ...reverseProperties(folder, schemas)]),
		[folder, schema, schemas]
	);
	const viewKey = JSON.stringify(view);
	const isGallery = view.type === 'gallery';
	// A different view starts again from the first rows
	const rowCap = (cap.view === viewKey ? cap.rows : firstRows) ?? (isGallery ? PAGE_SIZE : null);
	const fetched =
		rowCap != null && (isGallery || inView.offset >= rowCap)
			? { offset: 0, limit: rowCap }
			: inView;
	const limit = rowCap == null ? fetched.limit : Math.min(fetched.limit, rowCap - fetched.offset);
	const query = React.useMemo(
		() =>
			schema == null
				? null
				: {
						...toRowQuery(folder, { ...schema, properties }, view, limit, thisPath),
						offset: fetched.offset
					},
		[folder, schema, properties, view, limit, thisPath, fetched.offset]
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
		loadMore: () => setCap({ view: viewKey, rows: (rowCap ?? matching) + PAGE_SIZE })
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

/** Rows of `folder` whose title contains `query`, by title, for relation pickers */
export function useRowSearch(
	folder: string | null,
	query: string
): { path: string; title: string }[] {
	const workspace = useWorkspace();
	const [results, setResults] = React.useState<{ path: string; title: string }[]>([]);
	React.useEffect(() => {
		if (folder == null) {
			return;
		}
		let isCurrent = true;
		const text = query.trim();
		const timer = window.setTimeout(
			() => {
				void workspace
					.queryRows({
						folder,
						filters: text === '' ? [] : [{ property: null, op: 'contains', value: text }],
						sorts: [{ property: null, descending: false }],
						groupBy: null,
						limit: SEARCH_RESULTS,
						this: null,
						today: localDate(new Date())
					})
					.then((page) => {
						if (isCurrent) {
							setResults(page.rows.map((r) => ({ path: r.path, title: r.title })));
						}
					});
			},
			text === '' ? 0 : 120
		);
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
		};
	}, [workspace, folder, query]);
	return results;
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
