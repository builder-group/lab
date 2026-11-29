import React from 'react';
import type { TDatabaseSchema } from './database';
import { DatabaseContent } from './DatabaseContent';
import { openFilterChip, useChipBar } from './FilterBar';
import { NewRowButton } from './NewRowButton';
import type { TDatabaseControls } from './PropertyMenu';
import { useDatabaseSchemas, useViewRows, type TDatabaseSchemaState } from './use-database';
import { useViews } from './use-views';
import { ViewBar } from './ViewBar';

/**
 * A database's page below its title: the saved views, the shown view's toolbar and its rows. The page module puts
 * the cover, icon and title above it, see `DatabasePage`.
 */
export const DatabaseBody: React.FC<TDatabaseBodyProps> = (props) => {
	const { folder, schema, database } = props;
	const { saveViews, editSchema, reload } = database;
	const schemas = useDatabaseSchemas();
	const views = useViews(folder, schema, saveViews);
	const rows = useViewRows(folder, schema, views.view);
	const chips = useChipBar();

	const { page } = rows;
	const controls: TDatabaseControls = {
		views,
		editSchema,
		reload,
		openFilter: (property) => openFilterChip(views, chips, property, rows.properties)
	};
	const matching = page?.matching ?? 0;
	const total = page?.total ?? 0;
	const count = matching === total ? String(total) : `${matching} of ${total}`;
	return (
		<>
			<div className="mt-4">
				<ViewBar
					views={views}
					properties={rows.properties}
					schemas={schemas}
					count={page == null ? '' : count}
					countLabel={`${count} ${total === 1 ? 'page' : 'pages'}`}
					chips={chips}
					trailing={
						<NewRowButton
							folder={folder}
							schema={schema}
							properties={rows.properties}
							view={views.view}
							onCreated={rows.reload}
						/>
					}
				/>
			</div>
			<DatabaseContent
				folder={folder}
				schema={schema}
				schemas={schemas}
				view={views.view}
				rows={rows}
				controls={controls}
				views={views}
			/>
		</>
	);
};

interface TDatabaseBodyProps {
	folder: string;
	schema: TDatabaseSchema;
	database: TDatabaseSchemaState;
}
