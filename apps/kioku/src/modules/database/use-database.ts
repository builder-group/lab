import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { joinPath, useWorkspace } from '../workspace';
import { DATABASE_FILE } from '../workspace/tree';
import { parseRow, parseSchema, type TDatabaseSchema, type TRow } from './database';

/** Schema of the database at `folder`, `null` when the folder isn't a database */
export function useDatabaseSchema(folder: string): TDatabaseSchema | null {
	const workspace = useWorkspace();
	const schemaPath = joinPath(folder, DATABASE_FILE);
	const exists = useCompute(workspace.$files, (files) => files.some((f) => f.path === schemaPath), [
		schemaPath
	]);
	const changes = useFeatureState(workspace.versions.$changes);
	const [schema, setSchema] = React.useState<TDatabaseSchema | null>(null);

	React.useEffect(() => {
		if (!exists) {
			return;
		}
		let isCurrent = true;
		void workspace.read(schemaPath).then((text) => {
			if (isCurrent) {
				setSchema(parseSchema(text));
			}
		});
		return () => {
			isCurrent = false;
		};
	}, [workspace, schemaPath, exists, changes]);
	return exists ? schema : null;
}

/** Rows of the database at `folder`, reloaded when files change on disk */
export function useDatabaseRows(folder: string): TRow[] | null {
	const workspace = useWorkspace();
	const rowPaths = useCompute(
		workspace.$files,
		(files) =>
			files
				.filter((f) => !f.isDir && f.path.startsWith(`${folder}/`) && f.path.endsWith('.md'))
				.map((f) => f.path),
		[folder],
		(a, b) => a.join('\n') === b.join('\n')
	);
	const changes = useFeatureState(workspace.versions.$changes);
	const [rows, setRows] = React.useState<TRow[] | null>(null);

	React.useEffect(() => {
		let isCurrent = true;
		void Promise.all(rowPaths.map(async (path) => parseRow(path, await workspace.read(path)))).then(
			(loaded) => {
				if (isCurrent) {
					setRows(loaded);
				}
			}
		);
		return () => {
			isCurrent = false;
		};
	}, [workspace, rowPaths, changes]);
	return rows;
}
