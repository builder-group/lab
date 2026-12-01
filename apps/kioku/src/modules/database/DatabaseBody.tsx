import React from 'react';
import type { TDatabaseSchema } from './database';
import { DatabaseContent } from './DatabaseContent';
import { openFilterChip, useChipBar } from './filters/FilterBar';
import type { TDatabaseControls } from './properties/PropertyMenu';
import { NewRowButton } from './rows/NewRowButton';
import { useViewRows } from './rows/use-view-rows';
import { useDatabaseSchemas, type TDatabaseSchemaState } from './use-database';
import { useViews } from './views/use-views';
import { ViewBar } from './views/ViewBar';

/**
 * A database's page below its title: the saved views, the shown view's toolbar and its rows. The page module puts
 * the cover, icon and title above it, see `DatabasePage`.
 */
export const DatabaseBody: React.FC<TDatabaseBodyProps> = (props) => {
	const { folder, schema, database } = props;
	const { saveViews, editSchema, reload } = database;
	const schemas = useDatabaseSchemas();
	const views = useViews(folder, schema, saveViews);
	// Not saved in the view, as in Notion
	const [search, setSearch] = React.useState('');
	const rows = useViewRows(folder, schema, views.view, null, null, search);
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
					count={page == null ? '' : count}
					countLabel={`${count} ${total === 1 ? 'page' : 'pages'}`}
					chips={chips}
					search={search}
					onSearch={setSearch}
					trailing={() => (
						<NewRowButton
							folder={folder}
							schema={schema}
							properties={rows.properties}
							view={views.view}
							onCreated={rows.reload}
						/>
					)}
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
				search={search}
				onClearSearch={() => setSearch('')}
			/>
		</>
	);
};

interface TDatabaseBodyProps {
	folder: string;
	schema: TDatabaseSchema;
	database: TDatabaseSchemaState;
}
