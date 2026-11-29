import { diffLines } from 'diff';
import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type Version } from '@/environment';
import { useWorkspace } from '../workspace';
import { reviewItems, type TReviewItem } from './review-items';
import { useText } from './use-text';

/** Every change not in a version yet, following the 1.5 s changes poll */
export function useReviewItems(): TReviewItem[] {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	return React.useMemo(() => reviewItems(changes, workspace.info.user), [changes, workspace]);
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
export function useVersions(path: string | null | undefined): Version[] | null {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	const history = useFeatureState(workspace.versions.$history);
	const [versions, setVersions] = React.useState<{ path: string | null; list: Version[] } | null>(
		null
	);
	React.useEffect(() => {
		if (path === undefined) {
			return;
		}
		let isCurrent = true;
		void commands.versions(workspace.root, path).then((list) => {
			if (isCurrent) {
				setVersions({ path, list });
			}
		});
		return () => {
			isCurrent = false;
		};
		// Changes refresh after every save, and history whenever a ref moves, also outside the app
	}, [workspace, path, changes, history]);
	return path !== undefined && versions?.path === path ? versions.list : null;
}
