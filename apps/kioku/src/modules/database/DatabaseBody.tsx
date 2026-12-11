import React from 'react';
import { useIsReadOnly } from '../workspace';
import { viewProblems, type TDatabaseSchema } from './database';
import { DatabaseContent } from './DatabaseContent';
import { openFilterChip, openFilters, useChipBar } from './filters/FilterBar';
import type { TDatabaseControls, TViews } from './properties/PropertyMenu';
import { NewRowButton } from './rows/NewRowButton';
import { useViewRows } from './rows/use-view-rows';
import { useDatabaseSchemas, type TDatabaseSchemaState } from './use-database';
import { useDatabaseViews } from './views/use-views';
import { inLayout, useShownView, viewRequest } from './views/view-query';
import { ViewBar } from './views/ViewBar';

/**
 * A database's page below its title: the saved views, the shown view's toolbar and its rows. The page module puts
 * the cover, icon and title above it, see `DatabasePage`.
 */
export const DatabaseBody: React.FC<TDatabaseBodyProps> = (props) => {
	const { folder, schema, database } = props;
	const { edit, editSchema, reload } = database;
	const schemas = useDatabaseSchemas();
	const isReadOnly = useIsReadOnly();
	const saved = useDatabaseViews(folder, schema.views, edit);
	// Not saved in the view, as in Notion
	const [search, setSearch] = React.useState('');
	const request = React.useMemo(
		() => viewRequest(folder, schema, { kind: 'shown', view: saved.view }, null, search),
		[folder, schema, saved.view, search]
	);
	const shown = useShownView(request);
	const rows = useViewRows(schema, shown, saved.view.limit);
	const views: TViews = {
		...saved,
		columns: shown?.columns ?? [],
		inLayout: (view, layout) => inLayout(folder, schema, view, layout.type)
	};
	const chips = useChipBar();

	const { page } = rows;
	const controls: TDatabaseControls | null = isReadOnly
		? null
		: {
				views,
				editSchema,
				reload,
				openFilter: (property) => openFilterChip(views, chips, property, rows.properties),
				editFilters: () => openFilters(views, chips)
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
					toolbarOf={folder}
					trailing={
						isReadOnly
							? undefined
							: () => (
									<NewRowButton
										folder={folder}
										schema={schema}
										onNew={(template) => rows.held.addRow({ template, isOpened: true })}
									/>
								)
					}
				/>
			</div>
			<DatabaseContent
				folder={folder}
				schema={schema}
				schemas={schemas}
				shown={shown}
				rows={rows}
				controls={controls}
				views={isReadOnly ? null : views}
				search={search}
				problems={viewProblems(schema.diagnostics, saved.view.name)}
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
