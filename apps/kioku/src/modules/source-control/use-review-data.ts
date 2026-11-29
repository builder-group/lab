import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type Version } from '@/environment';
import { useWorkspace } from '../workspace';
import { partsOf, type TPart } from './parts';
import { reviewItems, type TReviewItem } from './review-items';
import { useText } from './use-text';

/** Every change not in a version yet, following `VersionsCx`'s change list */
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

/** A file's change not in a version yet, as Rust's `change_parts` splits and credits it */
export interface TChangeParts {
	/** Blob id of the file the parts were split from, which Discard and Keep name, `null` when it is deleted */
	seen: string | null;
	parts: TPart[];
}

/**
 * The parts of `path`'s change, read again whenever `revision` changes, `undefined` while loading. `null`, for a
 * file that isn't text, has none.
 */
export function useChangeParts(path: string | null, revision: unknown): TChangeParts | undefined {
	const workspace = useWorkspace();
	const [loaded, setLoaded] = React.useState<{ path: string; value: TChangeParts } | null>(null);
	React.useEffect(() => {
		if (path == null) {
			return;
		}
		let isCurrent = true;
		void commands
			.changeParts(workspace.root, path)
			.then(
				(found): TChangeParts => ({
					seen: found.seen,
					parts: partsOf(found.pieces, workspace.info.user)
				}),
				(error: unknown): TChangeParts => {
					console.error(error);
					return NO_PARTS;
				}
			)
			.then((value) => {
				if (isCurrent) {
					setLoaded({ path, value });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, revision]);
	if (path == null) {
		return NO_PARTS;
	}
	// The parts of an earlier revision still show while the new ones load, so the review doesn't blink
	return loaded?.path === path ? loaded.value : undefined;
}

const NO_PARTS: TChangeParts = { seen: null, parts: [] };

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
