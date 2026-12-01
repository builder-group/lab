import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type Version } from '@/environment';
import { useWorkspace } from '../../workspace';

/** The workspace's versions as History shows them, loaded a page at a time */
export interface THistory {
	/** Newest first, `null` until the first page loads */
	versions: Version[] | null;
	/** Whether older versions are left to load */
	hasMore: boolean;
	/** Loads the next page of older versions, once at a time */
	loadMore: () => void;
}

/** Versions in a page of History */
export const HISTORY_PAGE = 50;

/**
 * The workspace's versions, `HISTORY_PAGE` at first and that many more on each `loadMore`. They load again whenever
 * a version may have been made, as many as were shown, so a long list keeps its length and place.
 */
export function useHistory(): THistory {
	const workspace = useWorkspace();
	// History moves whenever a ref does, also outside the app, and a version empties changes
	const history = useFeatureState(workspace.versions.$history);
	const changeCount = useCompute(workspace.versions.$changes, (changes) => changes.length);
	const [loaded, setLoaded] = React.useState<{ versions: Version[]; hasMore: boolean } | null>(
		null
	);
	const shownRef = React.useRef(HISTORY_PAGE);
	const isLoadingMoreRef = React.useRef(false);

	React.useEffect(() => {
		let isCurrent = true;
		const limit = Math.max(HISTORY_PAGE, shownRef.current);
		void commands.versions(workspace.root, null, null, limit).then(
			(versions) => {
				if (isCurrent) {
					shownRef.current = versions.length;
					setLoaded({ versions, hasMore: versions.length === limit });
				}
			},
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [workspace, history, changeCount]);

	const loadMore = React.useCallback(() => {
		const last = loaded?.versions.at(-1);
		if (loaded?.hasMore !== true || last == null || isLoadingMoreRef.current) {
			return;
		}
		isLoadingMoreRef.current = true;
		void commands
			.versions(workspace.root, null, last.id, HISTORY_PAGE)
			.then(
				(older) =>
					setLoaded((current) => {
						// A reload meanwhile already holds what it holds; the next call goes on from there
						if (current?.versions.at(-1)?.id !== last.id) {
							return current;
						}
						shownRef.current = current.versions.length + older.length;
						return {
							versions: [...current.versions, ...older],
							hasMore: older.length === HISTORY_PAGE
						};
					}),
				(error: unknown) => console.error(error)
			)
			.finally(() => {
				isLoadingMoreRef.current = false;
			});
	}, [workspace, loaded]);

	return { versions: loaded?.versions ?? null, hasMore: loaded?.hasMore ?? false, loadMore };
}

/**
 * Whether a first load has lasted `ms`, so results that arrive quickly never flash a loading state. Loads after the
 * first, which show what they had meanwhile, count as slow at once.
 */
export function useIsSlow(isLoading: boolean, ms = 150): boolean {
	const [isSlow, setIsSlow] = React.useState(false);
	React.useEffect(() => {
		if (!isLoading) {
			return;
		}
		const timer = window.setTimeout(() => setIsSlow(true), ms);
		return () => window.clearTimeout(timer);
	}, [isLoading, ms]);
	return isLoading && isSlow;
}
