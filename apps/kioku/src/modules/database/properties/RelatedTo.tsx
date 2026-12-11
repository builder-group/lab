import React from 'react';
import { PopoverLabel, SearchList } from '@/components';
import { foldText, rankMatch } from '@/lib';
import { PageIcon, pagePlace, useWorkspace, type WorkspaceCx } from '../../workspace';
import { databaseChoices, type TDatabaseChoice } from '../database';

/**
 * The database a new relation links to, which Notion asks for first: this one, for rows that link to each other,
 * then the others by title
 */
export const RelatedTo: React.FC<TRelatedToProps> = (props) => {
	const { folder, folders, onPick } = props;
	const workspace = useWorkspace();
	const [query, setQuery] = React.useState('');
	const choices = workspaceDatabases(folders, workspace);
	const own = choices.find((c) => c.folder === folder);
	const others = choices.filter((c) => c.folder !== folder);
	const items = [...(own != null ? [{ ...own, detail: 'This database' }] : []), ...others]
		.filter((c) => isNamed(c, query))
		.map(databaseItem);

	return (
		<>
			<PopoverLabel>Related to</PopoverLabel>
			<SearchList
				className="max-h-64"
				items={items}
				isFiltered
				query={query}
				onQueryChange={setQuery}
				onSelect={onPick}
				placeholder="Search for a database…"
				emptyText="No databases"
			/>
		</>
	);
};

/** Whether what is typed names a database, by its title or folder, as everything does before anything is */
/** The databases at `folders` to pick from, by title and where each is in `workspace`, see `databaseChoices` */
export function workspaceDatabases(
	folders: Iterable<string>,
	{ tree }: WorkspaceCx
): TDatabaseChoice[] {
	return databaseChoices(
		folders,
		(f) => tree.titleOf(f),
		(f) => pagePlace(f, tree)
	);
}

export function isNamed(choice: TDatabaseChoice, query: string): boolean {
	const needle = foldText(query.trim());
	return (
		needle === '' ||
		rankMatch(choice.title, needle) != null ||
		rankMatch(choice.folder, needle) != null
	);
}

/** A database in a list to pick one from: its icon and title, and what tells it from the others at the end */
export function databaseItem(choice: TDatabaseChoice): {
	value: string;
	label: string;
	content: React.ReactNode;
} {
	return {
		value: choice.folder,
		label: choice.title,
		content: (
			<>
				<PageIcon path={choice.folder} kind="database" />
				<span className="truncate">{choice.title}</span>
				{choice.detail != null ? (
					<span className="text-subtle ml-auto max-w-[50%] shrink-0 truncate pl-2 text-xs">
						{choice.detail}
					</span>
				) : null}
			</>
		)
	};
}

interface TRelatedToProps {
	/** The database the relation is added to */
	folder: string;
	/** Every database */
	folders: readonly string[];
	onPick: (folder: string) => void;
}
