import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type Version } from '@/environment';
import { markdownHost } from '../editor';
import { useWorkspace } from '../workspace';
import { lineBlocks, type TPageBlocks } from './diff/diff-rows';
import { partsOf, partsText, type TPart } from './diff/parts';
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
 * The change from `before` to `after` in parts as Rust's `split_texts` splits it, for a diff nothing acts on, such as
 * a version's, `undefined` until the texts load and split. The last parts still show while new ones split.
 */
export function useSplitTexts(
	before: string | null | undefined,
	after: string | null | undefined
): TPart[] | undefined {
	const [parts, setParts] = React.useState<TPart[] | undefined>(undefined);
	React.useEffect(() => {
		if (before === undefined || after === undefined) {
			return;
		}
		let isCurrent = true;
		void commands
			.splitTexts(before ?? '', after ?? '')
			.then(
				(pieces) => partsOf(pieces, null),
				(error: unknown): TPart[] => {
					console.error(error);
					return [];
				}
			)
			.then((value) => {
				if (isCurrent) {
					setParts(value);
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [before, after]);
	return parts;
}

/**
 * Each line's top-level block on both sides of a page's change, as the crate reads the page, and on each side whether
 * the body's leading level-1 heading is the page's title, Rust's `PageFile.isHeadingTitle`, with the parts they were
 * read for, `null` until the first read. The last read still shows while a new one loads, so the page doesn't blink.
 */
export function usePageBlocks(parts: TPart[]): TPageRead | null {
	const [read, setRead] = React.useState<TPageRead | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		const readSide = async (side: 'before' | 'after'): Promise<TSideRead> => {
			const text = partsText(parts, side);
			const [{ blocks }, file] = await Promise.all([
				markdownHost.parse(text),
				commands.readPageFile(text)
			]);
			return {
				lines: lineBlocks(
					text,
					blocks.map((b) => b.span)
				),
				isHeadingTitle: file.isHeadingTitle
			};
		};
		void Promise.all([readSide('before'), readSide('after')])
			.catch((error: unknown): TSideRead[] => {
				// Without the blocks every line is a block of its own
				console.error(error);
				return [];
			})
			.then(([before = NO_SIDE, after = NO_SIDE]) => {
				if (isCurrent) {
					setRead({
						parts,
						blocks: { before: before.lines, after: after.lines },
						isHeadingTitle: { before: before.isHeadingTitle, after: after.isHeadingTitle }
					});
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [parts]);
	return read;
}

export interface TPageRead {
	parts: TPart[];
	blocks: TPageBlocks;
	/** Whether each side's leading level-1 heading is the page's title, which the page's header shows */
	isHeadingTitle: { before: boolean; after: boolean };
}

interface TSideRead {
	lines: number[];
	isHeadingTitle: boolean;
}

const NO_SIDE: TSideRead = { lines: [], isHeadingTitle: false };

/**
 * A version with all its files, or with `path` as that page's history lists it, holding only the page; `undefined`
 * while loading or without `id`, and `null` when it isn't in the history, such as after a branch switch
 */
export function useVersion(id: string | null, path: string | null): Version | null | undefined {
	const workspace = useWorkspace();
	const history = useFeatureState(workspace.versions.$history);
	const [loaded, setLoaded] = React.useState<{ key: string; version: Version | null } | null>(null);
	const key = `${id ?? ''}:${path ?? ''}`;
	React.useEffect(() => {
		if (id == null) {
			return;
		}
		let isCurrent = true;
		void commands.version(workspace.root, id, path).then(
			(version) => {
				if (isCurrent) {
					setLoaded({ key, version });
				}
			},
			(error: unknown) => {
				console.error(error);
				if (isCurrent) {
					setLoaded({ key, version: null });
				}
			}
		);
		return () => {
			isCurrent = false;
		};
		// History moves whenever a ref does, also outside the app
	}, [workspace, id, path, key, history]);
	return id != null && loaded?.key === key ? loaded.version : undefined;
}
