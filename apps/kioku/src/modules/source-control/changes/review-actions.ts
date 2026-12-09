import React from 'react';
import { tellError, toasts } from '@/components';
import type { Discarded, DiscardedFile } from '@/environment';
import { isTypingTarget } from '@/lib';
import type { WorkspaceCx } from '../../workspace';
import { creditedNames, isMixed, type TReviewItem } from '../review-items';

/**
 * Discards a file's change. In a file agents wrote or something outside Kioku changed, only their change goes and
 * your edits stay, which its label and toast say when there are some (`discardLabel`); where the two overlap, the
 * toast offers to discard the whole file. Any other change goes back to its last version. Each acts only on the file
 * as the review showed it, and the toast's Undo puts back what it overwrote. Resolves to whether it discarded.
 */
export async function discardChange(workspace: WorkspaceCx, item: TReviewItem): Promise<boolean> {
	if (item.from != null) {
		return discardRename(workspace, item, item.from);
	}
	return discarded(
		workspace,
		item.path,
		(seen) => workspace.changes.discard(item.path, seen),
		item.id,
		item
	);
}

/**
 * Runs `discard` from `seen`, the blob id the review showed, and tells it done with Undo. When the credited change and
 * the person's edits overlap (`tangled`), the toast offers to discard the whole file of `item`.
 */
async function discarded(
	workspace: WorkspaceCx,
	path: string,
	discard: (seen: string | null) => Promise<Discarded>,
	seen: string | null,
	item?: TReviewItem
): Promise<boolean> {
	let done: Discarded;
	try {
		done = await discard(seen);
	} catch (error) {
		tellError("Couldn't discard the change", error);
		return false;
	}
	if (done.kind === 'done') {
		tellDiscarded(workspace, path, done, discard, item != null && isMixed(item) ? item : null);
		return true;
	}
	const agents = item != null ? creditedNames(item) : '';
	const id = toasts.add({
		title: `Your edits and ${agents}'s change overlap`,
		description: `They change the same lines of ${workspace.tree.pageTitle(path)}, so ${agents}'s change can't be discarded alone.`,
		type: 'warning',
		actionProps: {
			children: 'Discard all',
			onClick: () => {
				toasts.close(id);
				void discarded(workspace, path, (from) => workspace.changes.revert(path, from), seen);
			}
		}
	});
	return false;
}

/**
 * Renames a page back to where it was in the last version, with the links the rename changed, and puts its text back,
 * in one op (`commands::discard_rename`). Undo in the toast renames it again and puts its text back, in one op too.
 */
async function discardRename(
	workspace: WorkspaceCx,
	item: TReviewItem,
	from: string
): Promise<boolean> {
	let done: Discarded;
	try {
		done = await workspace.changes.discardRename(item.path, from, item.id);
	} catch (error) {
		tellError("Couldn't discard the rename", error);
		return false;
	}
	const kept = done.kind === 'done' ? done.kept : null;
	let now = done.kind === 'done' ? done.id : null;
	// A step only the toast takes back, see `tellDiscarded`
	const step =
		kept != null
			? {
					undo: () => workspace.changes.undoDiscard(from, kept, now, item.path),
					redo: async () => {
						const again = await workspace.changes.discardRename(item.path, from, kept);
						now = again.kind === 'done' ? again.id : null;
					},
					places: []
				}
			: null;
	if (step != null) {
		workspace.history.record(step);
	}
	workspace.history.toast(step, {
		title: `Discarded renaming ${workspace.tree.pageTitle(from)}`,
		failure: "Couldn't bring the change back"
	});
	return true;
}

/**
 * What Discard on a file says it does: "Discard Claude Code's change" when your own edits are in the file too, which
 * it keeps, else "Discard changes", the whole change
 */
export function discardLabel(item: TReviewItem): string {
	return isMixed(item) ? `Discard ${creditedNames(item)}'s change` : 'Discard changes';
}

/**
 * Tells a discard done, with Undo when it overwrote a file: a step of the history that puts that file back
 * (`undoDiscard`), while the file is still what the discard left, and does the discard again from it. It has no
 * places, so only the toast takes it back, not ⌘Z. Discard's own commands record no step. `mixed`, a file that held
 * your edits beside a credited change, says whose change went and that yours stay.
 */
function tellDiscarded(
	workspace: WorkspaceCx,
	path: string,
	first: Extract<Discarded, { kind: 'done' }>,
	discard: (seen: string | null) => Promise<Discarded>,
	mixed: TReviewItem | null
): void {
	let done = first;
	const kept = first.kept;
	const step =
		kept != null
			? {
					undo: () => workspace.changes.undoDiscard(path, done.kept ?? kept, done.id),
					redo: async () => {
						const again = await discard(kept);
						if (again.kind === 'done') {
							done = again;
						}
					},
					places: []
				}
			: null;
	if (step != null) {
		workspace.history.record(step);
	}
	const title = workspace.tree.pageTitle(path);
	workspace.history.toast(step, {
		title:
			mixed != null
				? `Discarded ${creditedNames(mixed)}'s change to ${title}`
				: `Discarded changes to ${title}`,
		description: mixed != null ? 'Your own edits stay.' : undefined,
		failure: "Couldn't bring the change back"
	});
}

/**
 * Discards every change of `items` as the review showed them, in one op (`commands::discard_all`): renames taken back,
 * every other file back to its last version, new files deleted and deleted ones back. Nothing changes when a file
 * changed since the review. The toast's Undo is one step of the history that puts every file back as it was, with who
 * made its change, and renames each page again; like a Discard's, only the toast takes it back.
 */
export async function discardAll(workspace: WorkspaceCx, items: TReviewItem[]): Promise<void> {
	const changes = items.map((item) => ({ path: item.path, from: item.from, seen: item.id }));
	let files: DiscardedFile[];
	try {
		files = await workspace.changes.discardAll(changes);
	} catch (error) {
		tellError("Couldn't discard the changes", error);
		return;
	}
	const step =
		files.length > 0
			? {
					undo: () => workspace.changes.undoDiscardAll(files),
					redo: async () => {
						files = await workspace.changes.discardAll(changes);
					},
					places: []
				}
			: null;
	if (step != null) {
		workspace.history.record(step);
	}
	const only = items.length === 1 ? items[0] : undefined;
	workspace.history.toast(step, {
		title:
			only != null
				? `Discarded changes to ${workspace.tree.pageTitle(only.path)}`
				: `Discarded changes to ${items.length} files`,
		failure: "Couldn't bring the changes back"
	});
}

/**
 * What Discard all's confirm says goes: every file back to its last version, and by name the new pages it deletes,
 * which no version holds, then that Undo brings it back
 */
export function discardAllWarning(items: readonly TReviewItem[], pages: TPages): string {
	const added = items
		.filter((item) => item.status === 'added' && pages.isPage(item.path))
		.map((item) => `“${pages.title(item.path)}”`);
	const undo = 'Undo right after brings it all back.';
	if (added.length === 0) {
		return `Every file goes back to its last version. ${undo}`;
	}
	const named = added.length > 3 ? [...added.slice(0, 2), `${added.length - 2} more`] : added;
	const list =
		named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
	const deleted = added.length === 1 ? `the new page ${list} is` : `the new pages ${list} are`;
	return `Every file goes back to its last version, and ${deleted} deleted. ${undo}`;
}

/** Files whose change shows as text; images and other attachments don't */
export function isText(path: string): boolean {
	return /\.(md|markdown|ya?ml|txt|json|csv)$/i.test(path) || !/\.[^/]+$/.test(path);
}

/**
 * ⌘⌫ discards a review's change, or with a change focused, that change. Ignored while typing, where ⌘⌫ deletes to
 * the line's start.
 */
export function useReviewKeys(onDiscard: (changes: number[] | null) => void): void {
	const handlerRef = React.useRef(onDiscard);
	React.useEffect(() => {
		handlerRef.current = onDiscard;
	});
	React.useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if (!isDiscardKey(e) || e.defaultPrevented || isTypingTarget(e.target)) {
				return;
			}
			e.preventDefault();
			handlerRef.current(focusedChanges());
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, []);
}

/** ⌘⌫, see `useReviewKeys` */
function isDiscardKey(e: KeyboardEvent): boolean {
	return e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey && e.key === 'Backspace';
}

/** The changes of the focused section in a rendered diff, see `RenderedDiff` */
function focusedChanges(): number[] | null {
	const section = document.activeElement?.closest<HTMLElement>('[data-changes]');
	const value = section?.dataset['changes'];
	return value == null || value === '' ? null : value.split(' ').map(Number);
}

/** Which paths are pages and their titles, as the workspace knows them (`FileTree.isPage`, `FileTree.pageTitle`) */
export interface TPages {
	isPage: (path: string) => boolean;
	title: (path: string) => string;
}
