import React from 'react';
import { PAGE_BLEED_RIGHT, PAGE_TITLE, PageFrame } from '@/components';
import { PageCover, PageHeader, pageTitle, useWorkspace } from '../workspace';
import { DatabaseContent } from './DatabaseContent';
import { NewRowButton } from './NewRowButton';
import type { TDatabaseControls } from './PropertyMenu';
import { withDatabaseKey } from './schema-edit';
import { useDatabaseSchema, useDatabaseSchemas, useViewRows } from './use-database';
import { useViews } from './use-views';
import { ViewBar } from './ViewBar';

/** A database folder's page: its title, saved views and the shown view's rows */
export const DatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { folder } = props;
	const workspace = useWorkspace();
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
	const setKey = (key: 'icon' | 'cover', value: string | null): void => {
		void editSchema((text) => withDatabaseKey(text, key, value));
		if (key === 'icon') {
			workspace.showIcon(folder, value);
		}
	};
	// The cover's image path is relative to the database folder, as a page's is to the page
	const coverBase = `${folder}/database.yaml`;
	return (
		<>
			{schema.cover != null ? (
				<PageCover path={coverBase} cover={schema.cover} readOnly={false} onSet={setKey} />
			) : null}
			<PageFrame className={schema.cover != null ? 'pt-0' : 'pt-4'}>
				<PageHeader
					owner={folder}
					icon={schema.icon ?? null}
					hasCover={schema.cover != null}
					readOnly={false}
					onSet={setKey}
				>
					{title}
				</PageHeader>
				<div className={PAGE_BLEED_RIGHT}>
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
				</div>
			</PageFrame>
		</>
	);
};

interface TDatabaseViewProps {
	folder: string;
}
