import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { FileTextIcon, SearchList } from '@/components';
import type { TPagePickerProps } from '../editor';
import { folderTitle, parentPath, useWorkspace } from '../workspace';
import { matchPages } from './page-search';

/** Move to's page search: pages by title as the `[[` search finds them, except the open page the blocks are on */
export const PagePicker: React.FC<TPagePickerProps> = (props) => {
	const { onPick } = props;
	const workspace = useWorkspace();
	const path = useFeatureState(workspace.tabs.$path);
	const pages = useCompute(
		workspace.tree.$files,
		(files) => files.filter((f) => f.kind === 'page' && f.path !== path).map((f) => f.path),
		[path]
	);
	const recent = useFeatureState(workspace.$recent);
	const [query, setQuery] = React.useState('');
	const items = React.useMemo(
		() =>
			matchPages(pages, query, (path) => workspace.tree.pageTitle(path), 30, recent).map(
				(page) => ({
					value: page,
					label: workspace.tree.pageTitle(page),
					content: (
						<>
							<FileTextIcon className="text-faint" />
							<span className="min-w-0 flex-1 truncate">{workspace.tree.pageTitle(page)}</span>
							{parentPath(page) !== '' ? (
								<span className="text-faint max-w-24 truncate text-xs">
									{folderTitle(parentPath(page), workspace.tree)}
								</span>
							) : null}
						</>
					)
				})
			),
		[pages, query, workspace.tree, recent]
	);
	return (
		<SearchList
			items={items}
			query={query}
			onQueryChange={setQuery}
			onSelect={onPick}
			isFiltered
			placeholder="Move to page…"
			emptyText="No pages"
			className="min-h-0 flex-1"
		/>
	);
};
