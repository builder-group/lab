import { diffLines } from 'diff';
import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { host, type TVersion } from '@/environment';
import { useWorkspace } from '../workspace';
import { reviewGroups, type TReviewGroup } from './review-items';
import { useText } from './use-text';

/** The Changes list's groups, following the 1.5 s changes poll */
export function useReviewGroups(): TReviewGroup[] {
	const { versions } = useWorkspace();
	const sets = useFeatureState(versions.$suggestions);
	const changes = useFeatureState(versions.$changes);
	return React.useMemo(() => reviewGroups(sets, changes), [sets, changes]);
}

/** The two texts of a change, `undefined` while loading and `null` for a side that doesn't exist */
export function useTexts(
	before: string | null,
	after: string | null,
	revision: unknown
): [string | null | undefined, string | null | undefined] {
	const { root } = useWorkspace();
	return [useText(root, before, revision), useText(root, after, revision)];
}

export interface TLineCounts {
	added: number;
	removed: number;
}

export function lineCounts(before: string, after: string): TLineCounts {
	const counts = { added: 0, removed: 0 };
	for (const change of diffLines(before, after)) {
		if (change.added) {
			counts.added += change.count;
		} else if (change.removed) {
			counts.removed += change.count;
		}
	}
	return counts;
}

/**
 * Versions of a page, or of the whole workspace with `null`, newest first; `null` while loading and while `path` is
 * `undefined`, for a list that is folded away
 */
export function useVersions(path: string | null | undefined): TVersion[] | null {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	const [versions, setVersions] = React.useState<{ path: string | null; list: TVersion[] } | null>(
		null
	);
	React.useEffect(() => {
		if (path === undefined) {
			return;
		}
		let isCurrent = true;
		void host.versions(workspace.root, path).then((list) => {
			if (isCurrent) {
				setVersions({ path, list });
			}
		});
		return () => {
			isCurrent = false;
		};
		// Changes refresh after every save, which is when new versions appear
	}, [workspace, path, changes]);
	return path !== undefined && versions?.path === path ? versions.list : null;
}
