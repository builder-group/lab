import React from 'react';
import { tellError, toasts } from '@/components';
import type { Discarded } from '@/environment';
import { type WorkspaceCx } from '../../workspace';
import type { TReviewItem } from '../review-items';

/**
 * Keeps a file changed outside Kioku as your own, only while it is still what was reviewed. When it changed again
 * meanwhile, it stays for review with its new diff. Resolves to whether it was kept.
 */
export async function keepOutside(workspace: WorkspaceCx, path: string): Promise<boolean> {
	const change = workspace.versions.$outside.get().find((c) => c.path === path);
	if (change == null) {
		return false;
	}
	const changedAgain = await workspace.keep([change]);
	if (changedAgain.length > 0) {
		toasts.add({
			title: 'It changed again',
			type: 'warning',
			description: 'The file changed while you looked at it. Its new change shows now.'
		});
		return false;
	}
	return true;
}

/**
 * Discards a file's outside change, back to your own last text, while it is still what the review showed, with Undo
 * in the toast, which brings it back waiting for review. Resolves to whether it discarded.
 */
export async function discardOutside(workspace: WorkspaceCx, path: string): Promise<boolean> {
	const change = workspace.versions.$outside.get().find((c) => c.path === path);
	if (change == null) {
		return false;
	}
	return discarded(workspace, path, (seen) => workspace.undoOutsideChange(path, seen), change.id);
}

/**
 * Discards a file's change: one made outside Kioku goes back to your own last text. In a file agents wrote, only
 * their change goes and your edits stay; where the two overlap, the toast offers to discard the whole file. Any
 * other change goes back to its last version. Each acts only on the file as the review showed it, and the toast's
 * Undo puts back what it overwrote. Resolves to whether it discarded.
 */
export async function discardChange(workspace: WorkspaceCx, item: TReviewItem): Promise<boolean> {
	if (item.isOutside) {
		return discarded(
			workspace,
			item.path,
			(seen) => workspace.undoOutsideChange(item.path, seen),
			item.id
		);
	}
	if (item.from != null) {
		return discardRename(workspace, item, item.from);
	}
	return discarded(
		workspace,
		item.path,
		(seen) => workspace.discard(item.path, seen),
		item.id,
		item
	);
}

/**
 * Runs `discard` from `seen`, the blob id the review showed, and tells it done with Undo. When the agents' change and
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
		tellDiscarded(workspace, path, done, discard);
		return true;
	}
	const agents = [...new Set((item?.agents ?? []).map((edit) => edit.agent))].join(' and ');
	const id = toasts.add({
		title: `Your edits and ${agents}'s change overlap`,
		description: `They change the same lines of ${workspace.tree.pageTitle(path)}, so ${agents}'s change can't be discarded alone.`,
		type: 'warning',
		actionProps: {
			children: 'Discard all',
			onClick: () => {
				toasts.close(id);
				void discarded(workspace, path, (from) => workspace.revert(path, from), seen);
			}
		}
	});
	return false;
}

/**
 * Renames a page back to where it was in the last version, with the links the rename changed, and puts its text back,
 * in one op (`commands::discard_rename`). Undo in the toast puts the text back, then renames it again.
 */
async function discardRename(
	workspace: WorkspaceCx,
	item: TReviewItem,
	from: string
): Promise<boolean> {
	let done: Discarded;
	try {
		done = await workspace.discardRename(item.path, from, item.id);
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
					undo: async () => {
						await workspace.undoDiscard(from, kept, now);
						await workspace.renameTo(from, item.path);
					},
					redo: async () => {
						const again = await workspace.discardRename(item.path, from, kept);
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
 * Tells a discard done, with Undo when it overwrote a file: a step of the history that puts that file back
 * (`undoDiscard`), while the file is still what the discard left, and does the discard again from it. It has no
 * places, so only the toast takes it back, not ⌘Z. Discard's own commands record no step.
 */
function tellDiscarded(
	workspace: WorkspaceCx,
	path: string,
	first: Extract<Discarded, { kind: 'done' }>,
	discard: (seen: string | null) => Promise<Discarded>
): void {
	let done = first;
	const kept = first.kept;
	const step =
		kept != null
			? {
					undo: () => workspace.undoDiscard(path, done.kept ?? kept, done.id),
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
	workspace.history.toast(step, {
		title: `Discarded changes to ${workspace.tree.pageTitle(path)}`,
		failure: "Couldn't bring the change back"
	});
}

/** Discards every change not in a version yet, outside ones too, each only as the review showed it */
export async function discardAll(workspace: WorkspaceCx, items: TReviewItem[]): Promise<void> {
	for (const item of items) {
		try {
			if (item.from != null) {
				await workspace.discardRename(item.path, item.from, item.id);
			} else if (item.isOutside) {
				await workspace.undoOutsideChange(item.path, item.id);
			} else {
				await workspace.revert(item.path, item.id);
			}
		} catch (error) {
			tellError(`Couldn't discard ${workspace.tree.pageTitle(item.path)}`, error);
		}
	}
}

/** Files whose change shows as text; images and other attachments don't */
export function isText(path: string): boolean {
	return /\.(md|markdown|ya?ml|txt|json|csv)$/i.test(path) || !/\.[^/]+$/.test(path);
}

/**
 * ⌘↵ keeps and ⌘⌫ discards a review's change, or with a change focused, that change. Ignored while typing, where
 * ⌘⌫ deletes to the line's start.
 */
export function useReviewKeys(
	onKeep: ((changes: number[] | null) => void) | null,
	onDiscard: ((changes: number[] | null) => void) | null
): void {
	const handlersRef = React.useRef({ onKeep, onDiscard });
	React.useEffect(() => {
		handlersRef.current = { onKeep, onDiscard };
	});
	React.useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			const action = reviewKeyOf(e);
			if (action == null || e.defaultPrevented || isTyping(e.target)) {
				return;
			}
			const handler =
				action === 'keep' ? handlersRef.current.onKeep : handlersRef.current.onDiscard;
			if (handler == null) {
				return;
			}
			e.preventDefault();
			handler(focusedChanges());
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, []);
}

/** ⌘↵ for Keep and ⌘⌫ for Discard, see `useReviewKeys` */
function reviewKeyOf(e: KeyboardEvent | React.KeyboardEvent): 'keep' | 'discard' | null {
	if (!e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) {
		return null;
	}
	return e.key === 'Enter' ? 'keep' : e.key === 'Backspace' ? 'discard' : null;
}

function isTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || target.closest('input, textarea, select') != null)
	);
}

/** The changes of the focused section in a rendered diff, see `RenderedDiff` */
function focusedChanges(): number[] | null {
	const section = document.activeElement?.closest<HTMLElement>('[data-changes]');
	const value = section?.dataset['changes'];
	return value == null || value === '' ? null : value.split(' ').map(Number);
}
