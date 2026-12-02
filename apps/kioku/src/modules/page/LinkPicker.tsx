import { useCompute } from 'feature-react/state';
import React from 'react';
import { GlobeIcon, SearchList, Trash2Icon, type TSearchListItem } from '@/components';
import { foldText } from '@/lib';
import type { TLinkPickerProps } from '../editor';
import { PageIcon, parentPath, useWorkspace } from '../workspace';
import { linkOf, linkTargets, matchPages } from './page-search';

/**
 * The link field of selected text, as Notion's "Paste link or search pages": a web address typed or pasted links to
 * it, first in the list, and pages match by title as the `[[` search finds them. Remove link follows while the text
 * has one.
 */
export const LinkPicker: React.FC<TLinkPickerProps> = (props) => {
	const { current, onPickUrl, onPickPage, onRemove, onClose } = props;
	const workspace = useWorkspace();
	const pages = useCompute(workspace.tree.$files, (files) => linkTargets(files), []);
	const [query, setQuery] = React.useState(current);
	const items = React.useMemo((): TSearchListItem<string>[] => {
		const url = webUrl(query);
		const urlItems: TSearchListItem<string>[] =
			url != null
				? [
						{
							value: `url:${url}`,
							label: url,
							group: 'Link to web page',
							content: (
								<>
									<GlobeIcon className="text-faint" />
									<span className="min-w-0 flex-1 truncate">{url}</span>
								</>
							)
						}
					]
				: [];
		const pageItems = matchPages(
			pages,
			url != null ? '' : foldText(query.trim()),
			(path) => workspace.tree.pageTitle(path),
			url != null ? 0 : 8
		).map((path): TSearchListItem<string> => ({
			value: `page:${linkOf(workspace.tree, path)}`,
			label: workspace.tree.pageTitle(path),
			group: 'Link to page',
			content: (
				<>
					<PageIcon
						path={path}
						kind={workspace.tree.entry(path)?.kind === 'database' ? 'database' : 'page'}
					/>
					<span className="min-w-0 flex-1 truncate">{workspace.tree.pageTitle(path)}</span>
					{parentPath(path) !== '' ? (
						<span className="text-faint max-w-36 shrink-0 truncate text-xs">
							{workspace.tree.pageTitle(parentPath(path))}
						</span>
					) : null}
				</>
			)
		}));
		const removeItems: TSearchListItem<string>[] =
			onRemove != null
				? [
						{
							value: 'remove',
							label: 'Remove link',
							content: (
								<>
									<Trash2Icon className="text-faint" />
									<span>Remove link</span>
								</>
							)
						}
					]
				: [];
		return [...urlItems, ...pageItems, ...removeItems];
	}, [query, pages, onRemove, workspace]);

	return (
		<div
			className="flex min-h-0 flex-1 flex-col"
			onKeyDown={(event) => {
				if (event.key === 'Escape') {
					event.preventDefault();
					event.stopPropagation();
					onClose();
				}
			}}
		>
			<SearchList
				items={items}
				query={query}
				onQueryChange={setQuery}
				onSelect={(value) => {
					if (value === 'remove') {
						onRemove?.();
					} else if (value.startsWith('url:')) {
						onPickUrl(value.slice('url:'.length));
					} else {
						onPickPage(value.slice('page:'.length));
					}
				}}
				isFiltered
				placeholder="Paste link or search pages…"
				emptyText="Type a page's name or a web address"
				className="min-h-0 flex-1"
			/>
		</div>
	);
};

/** A web or email address as typed, with `https://` added to one without a scheme, such as `example.com/a` */
function webUrl(text: string): string | null {
	const typed = text.trim();
	if (/^(https?:\/\/|mailto:)\S+$/i.test(typed)) {
		return typed;
	}
	return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(typed) ? `https://${typed}` : null;
}
