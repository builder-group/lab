import React from 'react';
import { PAGE_TITLE, PageFrame } from '@/components';
import { DatabaseBody, useDatabaseSchema, withDatabaseKey } from '../database';
import { pageTitle, useWorkspace } from '../workspace';
import { PageCover, PageHeader } from './PageHeader';

/** A database folder's page: its cover, icon and title like a page's, then its views and rows */
export const DatabasePage: React.FC<TDatabasePageProps> = (props) => {
	const { folder } = props;
	const workspace = useWorkspace();
	const database = useDatabaseSchema(folder);
	const { schema, editSchema } = database;

	if (schema == null) {
		return null;
	}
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
			<PageFrame width="full" className={schema.cover != null ? 'pt-0' : 'pt-4'}>
				<PageHeader
					owner={folder}
					icon={schema.icon ?? null}
					hasCover={schema.cover != null}
					readOnly={false}
					layout="inline"
					onSet={setKey}
				>
					<h1 className={PAGE_TITLE}>{pageTitle(folder)}</h1>
				</PageHeader>
				<DatabaseBody folder={folder} schema={schema} database={database} />
			</PageFrame>
		</>
	);
};

interface TDatabasePageProps {
	folder: string;
}
