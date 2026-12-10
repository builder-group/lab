import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TLine } from '../editor';
import { pageName } from './page-file';
import { useWorkspace } from './WorkspaceProvider';

/**
 * The title to show for the page at `path`: what its title field holds while the rename to it is on its way, as
 * Notion shows a title in the sidebar and in rows as it is typed, else `title`, the one its file's name gives
 */
export function useShownTitle(path: string | null | undefined, title: string): string {
	const workspace = useWorkspace();
	const typed = useCompute(workspace.$titles, (titles) => (path == null ? null : titles[path]), [
		path
	]);
	// Shown again when Rust reads a new title for the path, such as one only its case changed in
	useCompute(workspace.tree.$fileTitles, (titles) => (path == null ? null : titles[path]), [path]);
	if (typed == null) {
		return title;
	}
	return typed.trim() === '' ? 'Untitled' : typed;
}

/**
 * A page's title as text, as `useShownTitle` gives it, for rows and cards that name a page: "New page" for an untitled
 * one, as the sidebar, a tab and the breadcrumb name it and Notion's rows do
 */
export const ShownTitle: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	return pageName(useShownTitle(path, workspace.tree.pageTitle(path)));
};

/**
 * The title of the page at `path` where it is typed, with its mentions and links: the one its field holds while the
 * rename to it is on its way, else the one read
 */
export function useTitleLine(path: string): TLine {
	const workspace = useWorkspace();
	const typed = useCompute(workspace.$titles, (titles) => titles[path], [path]);
	const read = useFeatureState(workspace.tree.$fileTitles);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- read again as either changes
	return React.useMemo(() => workspace.titleLine(path), [workspace, path, typed, read]);
}
