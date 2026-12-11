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
	return pageName(typed);
}

/** A page's title as text, as `useShownTitle` gives it, for rows and cards that name a page */
export const ShownTitle: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	return useShownTitle(path, workspace.tree.pageTitle(path));
};

/**
 * The title of the page at `path` where it is typed, with its mentions and links: the one its field holds while the
 * rename to it is on its way, else the one read
 */
export function useTitleLine(path: string): TLine {
	const workspace = useWorkspace();
	const typed = useCompute(workspace.$titles, (titles) => titles[path], [path]);
	const read = useCompute(workspace.tree.$fileTitles, () => workspace.tree.writtenTitleOf(path), [
		path
	]);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- read again as either changes
	return React.useMemo(() => workspace.titleLine(path), [workspace, path, typed, read]);
}

/**
 * The title of the page or database at `path` as its file holds it, with its mentions and links, for a field that
 * keeps what is typed in it until it renames
 */
export function useWrittenTitle(path: string): TLine {
	const workspace = useWorkspace();
	const read = useFeatureState(workspace.tree.$fileTitles);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- read again as the files' titles are
	return React.useMemo(() => workspace.tree.titleLine(path), [workspace, path, read]);
}
