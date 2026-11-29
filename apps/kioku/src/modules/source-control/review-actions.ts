import React from 'react';
import { tellError, toasts } from '@/components';
import { commands, type Discarded } from '@/environment';
import { openTargetOf, pageTitle, type TReviewTarget, type WorkspaceCx } from '../workspace';
import type { TReviewItem } from './review-items';

/**
 * Keeps a file changed outside Kioku as your own, only while it is still what was reviewed. When it changed again
 * meanwhile, it stays for review with its new diff. Resolves to whether it was kept.
 */
export async function keepOutside(workspace: WorkspaceCx, path: string): Promise<boolean> {
	const change = workspace.versions.$outside.get().find((c) => c.path === path);
	if (change == null) {
		return false;
	}
	const changedAgain = await workspace.versions.keep([change]);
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
 * Discards a file's change: one made outside Kioku goes back to your own last text. In a file agents wrote, only
 * their change goes and your edits stay; where the two overlap, the toast offers to discard the whole file. Any
 * other change goes back to its last version. A text file's change can be brought back from the toast. Resolves to
 * whether it discarded.
 */
export async function discardChange(workspace: WorkspaceCx, item: TReviewItem): Promise<boolean> {
	if (item.isOutside) {
		await workspace.undo(item.path);
		return true;
	}
	if (item.from != null) {
		return discardRename(workspace, item.path, item.from);
	}
	const text =
		item.after != null && isText(item.path) ? await readText(workspace, item.path) : null;
	let discarded: Discarded;
	try {
		discarded = await workspace.discard(item.path);
	} catch (error) {
		tellError("Couldn't discard the change", error);
		return false;
	}
	if (discarded.kind === 'tangled') {
		const agents = [...new Set(item.agents.map((edit) => edit.agent))].join(' and ');
		const id = toasts.add({
			title: `Your edits and ${agents}’s change overlap`,
			description: `They change the same lines of ${pageTitle(item.path)}, so ${agents}’s change can’t be discarded alone.`,
			type: 'warning',
			actionProps: {
				children: 'Discard all',
				onClick: () => {
					toasts.close(id);
					void discardWhole(workspace, item.path, text);
				}
			}
		});
		return false;
	}
	tellDiscarded(workspace, item.path, text, discarded.text);
	return true;
}

/**
 * Renames a page back to where it was in the last version, which points the links the rename changed back at it
 * too, then puts its text back. Undo in the toast renames it again with the text it had.
 */
async function discardRename(workspace: WorkspaceCx, path: string, from: string): Promise<boolean> {
	const text = isText(path) ? await readText(workspace, path) : null;
	try {
		await workspace.renameTo(path, from);
		await workspace.revert(from);
	} catch (error) {
		tellError("Couldn't discard the rename", error);
		return false;
	}
	const now = await readText(workspace, from);
	toasts.add({
		title: `Discarded renaming ${pageTitle(from)}`,
		actionProps: {
			children: 'Undo',
			onClick: () =>
				void (async () => {
					await workspace.renameTo(from, path);
					if (text != null && text !== now) {
						await workspace.restore(path, text, now);
					}
				})().catch((error: unknown) => {
					tellError("Couldn't bring the change back", error);
				})
		}
	});
	return true;
}

/** Puts a file back to its last version, your edits too, with Undo in the toast */
async function discardWhole(
	workspace: WorkspaceCx,
	path: string,
	text: string | null
): Promise<void> {
	try {
		await workspace.revert(path);
	} catch (error) {
		tellError("Couldn't discard the change", error);
		return;
	}
	tellDiscarded(workspace, path, text, await readText(workspace, path));
}

/** `text` is the file before the discard, `now` after it, from which Undo writes `text` back */
function tellDiscarded(
	workspace: WorkspaceCx,
	path: string,
	text: string | null,
	now: string | null
): void {
	toasts.add({
		title: `Discarded changes to ${pageTitle(path)}`,
		...(text != null
			? {
					actionProps: {
						children: 'Undo',
						onClick: () =>
							void workspace.restore(path, text, now).catch((error: unknown) => {
								tellError("Couldn't bring the change back", error);
							})
					}
				}
			: {})
	});
}

/** Discards every change not in a version yet, outside ones too */
export async function discardAll(workspace: WorkspaceCx, items: TReviewItem[]): Promise<void> {
	for (const item of items) {
		try {
			// A rename's old side, which its item stands for too
			if (item.from != null) {
				await workspace.revert(item.from);
			}
			await (item.isOutside ? workspace.undo(item.path) : workspace.revert(item.path));
		} catch (error) {
			tellError(`Couldn't discard ${pageTitle(item.path)}`, error);
		}
	}
}

async function readText(workspace: WorkspaceCx, path: string): Promise<string | null> {
	return commands.readText(workspace.root, path).catch(() => null);
}

/** Files whose change shows as text; images and other attachments don't */
export function isText(path: string): boolean {
	return /\.(md|markdown|ya?ml|txt|json|csv)$/i.test(path) || !/\.[^/]+$/.test(path);
}

/** Opens a review from the sidebar in the review tab, or with ⌘ in a tab of its own */
export function openReviewFrom(
	workspace: WorkspaceCx,
	target: TReviewTarget,
	e: React.MouseEvent
): void {
	workspace.openReview(target, openTargetOf(e));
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
