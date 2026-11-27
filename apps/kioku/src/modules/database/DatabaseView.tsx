import React from 'react';
import { PAGE_TITLE, PageFrame } from '@/components';
import { pageTitle } from '../workspace';
import { DatabaseContent } from './DatabaseContent';
import { NewRowButton } from './NewRowButton';
import type { TDatabaseControls } from './PropertyMenu';
import { useDatabaseSchema, useDatabaseSchemas, useViewRows } from './use-database';
import { useViews } from './use-views';
import { ViewBar } from './ViewBar';

/** A database folder's page: its title, saved views and the shown view's rows */
export const DatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { folder } = props;
	const { schema, saveViews, editSchema } = useDatabaseSchema(folder);
	const schemas = useDatabaseSchemas();
	const views = useViews(folder, schema, saveViews);
	const rows = useViewRows(folder, schema, schemas, views.view);
	const [isFilterOpen, setIsFilterOpen] = React.useState(false);

	if (schema == null) {
		return null;
	}
	const title = <h1 className={PAGE_TITLE}>{pageTitle(folder)}</h1>;
	const { page } = rows;
	const controls: TDatabaseControls = {
		views,
		editSchema,
		openFilter: () => setIsFilterOpen(true)
	};
	const matching = page?.matching ?? 0;
	const total = page?.total ?? 0;
	const count = matching === total ? String(total) : `${matching} of ${total}`;
	return (
		<PageFrame width="wide">
			{title}
			<div className="mt-6">
				<ViewBar
					views={views}
					properties={rows.properties}
					schemas={schemas}
					count={page == null ? '' : count}
					countLabel={`${count} ${total === 1 ? 'page' : 'pages'}`}
					isFilterOpen={isFilterOpen}
					setIsFilterOpen={setIsFilterOpen}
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
			/>
		</PageFrame>
	);
};

interface TDatabaseViewProps {
	folder: string;
}
