import { useFeatureState } from 'feature-react/state';
import { tellError } from '@/components';
import type { Version, VersionFile } from '@/environment';
import { useIsReadOnly, useWorkspace, type TDataStep } from '../../workspace';
import type { TPart } from '../diff/parts';
import { useSplitTexts, useTexts } from '../use-review-data';
import { useText } from '../use-text';
import type { TCompareWith } from './CompareWith';

/**
 * A page at a version, as the Versions tab and the page's history in place show it: its text at the version, the
 * text its changes are marked against, the version before or the page now, or itself when compared with nothing, and
 * Restore, which writes it as an edit of yours, not in a version yet, with Undo in its toast.
 */
export function usePageVersion(
	version: Version,
	file: VersionFile,
	compareWith: TCompareWith
): TPageVersion {
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const changes = useFeatureState(workspace.versions.$changes);
	// Read again when the page changes on disk, which moves its entry in the change list
	const change = changes.find((c) => c.path === file.path);
	const now = useText(workspace.root, `disk:${file.path}`, `${change?.id}`);
	const [previous, after] = useVersionTexts(version, file);
	// Compared with nothing, the page shows as it was, the same text on both sides
	const before =
		compareWith === 'nothing' && after != null ? after : compareWith === 'now' ? now : previous;
	// Nothing acts on a version's parts, so Rust splits them without crediting anyone
	const parts = useSplitTexts(before, after);
	const isSameAsNow = now !== undefined && after !== undefined && now === after;

	const restore = async (): Promise<boolean> => {
		if (after == null || now === undefined) {
			return false;
		}
		// One step only the toast takes back, as Discard's: Undo writes back the page as it was before, from the
		// restored text, like Undo after a delete
		const was = now;
		let step: TDataStep | null;
		try {
			step = await workspace.history.recordAction(async () => {
				// From the page as compared, so an edit that landed since merges or refuses the restore
				await workspace.changes.restore(file.path, after, was);
				return was != null
					? {
							undo: () => workspace.changes.restore(file.path, was, after),
							redo: () => workspace.changes.restore(file.path, after, was),
							places: []
						}
					: null;
			});
		} catch (error) {
			// Such as a page deleted meanwhile, or a full disk
			tellError("Couldn't restore this version", error);
			return false;
		}
		workspace.history.toast(step, {
			title: `Restored ${workspace.tree.pageTitle(file.path)}`,
			type: 'success',
			failure: "Couldn't undo the restore"
		});
		return true;
	};

	return {
		shown:
			before !== undefined && after !== undefined && parts !== undefined
				? { before, after, parts }
				: null,
		isSameAsNow,
		canRestore: !isReadOnly && after != null && workspace.tree.has(file.path) && !isSameAsNow,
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
