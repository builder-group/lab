import { useCompute, useFeatureState } from 'feature-react/state';
import { FileText } from 'lucide-react';
import React from 'react';
import { SearchList } from '@/components';
import type { TPagePickerProps } from '../blocks';
import { pageTitle, parentPath, useWorkspace } from '../workspace';
import { matchPages } from './page-search';

/** Move to's page search: pages by title as the `[[` search finds them, except the open page the blocks are on */
export const PagePicker: React.FC<TPagePickerProps> = (props) => {
	const { onPick } = props;
	const workspace = useWorkspace();
	const path = useFeatureState(workspace.$openPath);
	const pages = useCompute(
		workspace.$files,
		(files) =>
			files.filter((f) => !f.isDir && f.path.endsWith('.md') && f.path !== path).map((f) => f.path),
		[path]
	);
	const [query, setQuery] = React.useState('');
	const items = React.useMemo(
		() =>
			matchPages(pages, query, 30).map((page) => ({
				value: page,
				label: pageTitle(page),
				content: (
					<>
						<FileText className="text-icon-muted" />
						<span className="min-w-0 flex-1 truncate">{pageTitle(page)}</span>
						{parentPath(page) !== '' ? (
							<span className="text-muted-foreground-3 max-w-24 truncate text-xs">
								{parentPath(page)}
							</span>
						) : null}
					</>
				)
			})),
		[pages, query]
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
