import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TRow, TRowGroup, TRowPage, TRowQuery } from '@/environment';
import { joinPath, parentPath, tryOrTell, useWorkspace } from '../workspace';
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
			const next = withViews(await workspace.read(schemaPath), views, properties);
			await workspace.write(schemaPath, next);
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
				const next = change(await workspace.read(schemaPath));
				await workspace.write(schemaPath, next);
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
		const list = paths === '' ? [] : paths.split('\n');
		void Promise.all(
			list.map(async (path) => {
				const text = await workspace.read(path).catch(() => '');
				return [parentPath(path), parseSchema(text)] as const;
			})
		).then((entries) => {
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

/** One page of rows from the index, queried again when files change on disk */
export function useDatabaseRows(query: TRowQuery | null): TDatabaseRowsState {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const [revision, setRevision] = React.useState(0);
	const [page, setPage] = React.useState<{
		key: string;
		page: TRowPage;
		error: string | null;
	} | null>(null);
	const key = query == null ? null : JSON.stringify(query);

	React.useEffect(() => {
		if (key == null) {
			return;
		}
		let isCurrent = true;
		workspace
			.queryRows(JSON.parse(key) as TRowQuery)
			.then((result) => {
				if (isCurrent) {
					setPage({ key, page: result, error: null });
				}
			})
			.catch((error: unknown) => {
				// An empty result and the reason rather than a table stuck loading; the next change on disk queries again
				console.error(error);
				if (isCurrent) {
					setPage({
						key,
						page: { matching: 0, total: 0, rows: [] },
						error: error instanceof Error ? error.message : String(error)
					});
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, changes, diskRevision, revision]);

	const reload = React.useCallback(() => setRevision((n) => n + 1), []);
	// While a new query runs, the rows of the last one stay, so the table doesn't flash empty
	return {
		page: page?.page ?? null,
		error: page?.key === key ? (page?.error ?? null) : null,
		isStale: page?.key !== key,
		reload
	};
}

interface TDatabaseRowsState {
	page: TRowPage | null;
	/** Why the last query failed, such as a filter the index can't read */
	error: string | null;
	isStale: boolean;
	reload: () => void;
}

// Rows shown at first and added by "Load more", so big databases open fast
export const PAGE_SIZE = 100;

/**
 * The rows a view shows, with every property the database has, its own and the reverse sides other databases
 * add. Used by a database's page and, later, by views embedded in pages. `thisPath` is the page showing it.
 */
export function useViewRows(
	folder: string,
	schema: TDatabaseSchema | null,
	schemas: ReadonlyMap<string, TDatabaseSchema>,
	view: TView,
	thisPath: string | null = null
): TViewRowsState {
	const [limit, setLimit] = React.useState({ view: '', rows: PAGE_SIZE });
	const properties = React.useMemo(
		() => (schema == null ? [] : [...schema.properties, ...reverseProperties(folder, schemas)]),
		[folder, schema, schemas]
	);
	const viewKey = JSON.stringify(view);
	// A different view starts again from the first rows
	const rowLimit = limit.view === viewKey ? limit.rows : PAGE_SIZE;
	const query = React.useMemo(
		() =>
			schema == null
				? null
				: toRowQuery(folder, { ...schema, properties }, view, rowLimit, thisPath),
		[folder, schema, properties, view, rowLimit, thisPath]
	);
	const { page, error, isStale, reload } = useDatabaseRows(query);
	return {
		page,
		error,
		isStale,
		reload,
		properties,
		loadMore: () => setLimit({ view: viewKey, rows: rowLimit + PAGE_SIZE })
	};
}

interface TViewRowsState {
	page: TRowPage | null;
	error: string | null;
	isStale: boolean;
	reload: () => void;
	/** The database's properties, then the reverse sides other databases add */
	properties: TProperty[];
	loadMore: () => void;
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
	group: TRowGroup | null;
	rows: TRow[];
}

/** Splits rows into their groups: the index sends rows in group order and each group's count */
export function rowSections(page: TRowPage): TRowSection[] {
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
