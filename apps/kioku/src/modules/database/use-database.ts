import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TRowPage, TRowQuery } from '@/environment';
import { joinPath, useWorkspace } from '../workspace';
import { DATABASE_FILE } from '../workspace/tree';
import { parseSchema, withViews, type TDatabaseSchema, type TView } from './database';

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

	return { schema, saveViews };
}

interface TDatabaseSchemaState {
	schema: TDatabaseSchema | null;
	saveViews: (views: TView[]) => Promise<void>;
}

/** One page of rows from the index, queried again when files change on disk */
export function useDatabaseRows(query: TRowQuery | null): TDatabaseRowsState {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const [revision, setRevision] = React.useState(0);
	const [page, setPage] = React.useState<{ key: string; page: TRowPage } | null>(null);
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
					setPage({ key, page: result });
				}
			})
			.catch((error: unknown) => {
				// An empty result rather than a table stuck loading; the next change on disk queries again
				console.error(error);
				if (isCurrent) {
					setPage({ key, page: { matching: 0, total: 0, rows: [] } });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, changes, diskRevision, revision]);

	const reload = React.useCallback(() => setRevision((n) => n + 1), []);
	// While a new query runs, the rows of the last one stay, so the table doesn't flash empty
	return { page: page?.page ?? null, isStale: page?.key !== key, reload };
}

interface TDatabaseRowsState {
	page: TRowPage | null;
	isStale: boolean;
	reload: () => void;
}
