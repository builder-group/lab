import { useFeatureState } from 'feature-react/state';
import { tellError, toasts } from '@/components';
import type { Version, VersionFile } from '@/environment';
import { pageTitle, useWorkspace } from '../workspace';
import type { TPart } from './parts';
import type { TCompareWith } from './ShowChanges';
import { useSplitTexts, useTexts } from './use-review-data';
import { useText } from './use-text';

/**
 * A page at a version, as the Versions tab and the page's history in place show it: its text at the version, the
 * text its changes are marked against, the version before or the page now, or itself without Show changes, and
 * Restore, which writes it as an edit of yours, not in a version yet, with Undo in its toast.
 */
export function usePageVersion(
	version: Version,
	file: VersionFile,
	isShowingChanges: boolean,
	compareWith: TCompareWith
): TPageVersion {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	// Read again when the page changes on disk
	const change = changes.find((c) => c.path === file.path);
	const now = useText(
		workspace.root,
		`disk:${file.path}`,
		`${diskRevision}:${change?.origin}:${change?.id}`
	);
	const [previous, after] = useVersionTexts(version, file);
	// Without Show changes the page shows as it was, the same text on both sides
	const before =
		!isShowingChanges && after != null ? after : compareWith === 'now' ? now : previous;
	// Nothing acts on a version's parts, so Rust splits them without crediting anyone
	const parts = useSplitTexts(before, after);
	const isSameAsNow = now !== undefined && after !== undefined && now === after;

	const restore = async (): Promise<boolean> => {
		if (after == null || now === undefined) {
			return false;
		}
		try {
			// From the page as compared, so an edit that landed since merges or refuses the restore
			await workspace.restore(file.path, after, now);
		} catch (error) {
			// Such as a page changed outside Kioku meanwhile, which Rust refuses to write over
			tellError("Couldn't restore this version", error);
			return false;
		}
		// Undo writes back the page as it was before, from the restored text, like Undo after a delete
		const was = now;
		toasts.add({
			title: `Restored ${pageTitle(file.path)}`,
			type: 'success',
			...(was != null
				? {
						actionProps: {
							children: 'Undo',
							onClick: () =>
								void workspace.restore(file.path, was, after).catch((error: unknown) => {
									tellError("Couldn't undo the restore", error);
								})
						}
					}
				: {})
		});
		return true;
	};

	return {
		shown:
			before !== undefined && after !== undefined && parts !== undefined
				? { before, after, parts }
				: null,
		isSameAsNow,
		canRestore: after != null && workspace.exists(file.path) && !isSameAsNow,
		restore
	};
}

export interface TPageVersion {
	/** The texts shown and their parts once loaded, `null` for a side without the file */
	shown: { before: string | null; after: string | null; parts: TPart[] } | null;
	isSameAsNow: boolean;
	canRestore: boolean;
	/** Resolves to whether it restored */
	restore: () => Promise<boolean>;
}

/** A file's text before and after a version: in its parent, by the path it had there, and in the version */
function useVersionTexts(
	version: Version,
	file: VersionFile
): [string | null | undefined, string | null | undefined] {
	const before = file.state === 'added' ? null : `${version.id}^:${file.from ?? file.path}`;
	const after = file.state === 'deleted' ? null : `${version.id}:${file.path}`;
	return useTexts(before, after, version.id);
}
