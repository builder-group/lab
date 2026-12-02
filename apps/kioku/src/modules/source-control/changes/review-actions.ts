import React from 'react';
import { tellError, toasts } from '@/components';
import { commands, type Discarded } from '@/environment';
import { pageTitle, type WorkspaceCx } from '../../workspace';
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
		return discardRename(workspace, item.path, item.from);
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
		description: `They change the same lines of ${pageTitle(path)}, so ${agents}'s change can't be discarded alone.`,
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
 * Renames a page back to where it was in the last version, which points the links the rename changed back at it
 * too, then puts its text back. A page whose links are then all that differs from its last version gets that
 * version back, so a link written by the page's title reads as it did. Undo in the toast renames it again with the
 * text it had.
 */
async function discardRename(workspace: WorkspaceCx, path: string, from: string): Promise<boolean> {
	const text = isText(path) ? await readText(workspace, path) : null;
	const discard = async (): Promise<void> => {
		let rewritten: string[] = [];
		await workspace.renameTo(path, from, (paths) => (rewritten = paths));
		await workspace.revert(from, await seenOf(workspace, from));
		for (const other of rewritten.filter((p) => p !== from && /\.md$/i.test(p))) {
			const [now, last] = await Promise.all([
				readText(workspace, other),
				commands.readBlob(workspace.root, `HEAD:${other}`).catch(() => null)
			]);
			if (
				now != null &&
				last != null &&
				now !== last &&
				withoutLinkTargets(now) === withoutLinkTargets(last)
			) {
				await workspace.revert(other, await seenOf(workspace, other));
			}
		}
	};
	try {
		await discard();
	} catch (error) {
		tellError("Couldn't discard the rename", error);
		return false;
	}
	const now = await readText(workspace, from);
	// A step only the toast takes back, see `tellDiscarded`
	const step = {
		undo: async () => {
			await workspace.renameTo(from, path);
			if (text != null && text !== now) {
				await workspace.restore(path, text, now);
			}
		},
		redo: discard,
		places: []
	};
	workspace.history.record(step);
	workspace.history.toast(step, {
		title: `Discarded renaming ${pageTitle(from)}`,
		failure: "Couldn't bring the change back"
	});
	return true;
}

/** The blob id of the file at `path` as it is now */
async function seenOf(workspace: WorkspaceCx, path: string): Promise<string | null> {
	return (await commands.changeParts(workspace.root, path)).seen;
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
		title: `Discarded changes to ${pageTitle(path)}`,
		failure: "Couldn't bring the change back"
	});
}

/** Discards every change not in a version yet, outside ones too, each only as the review showed it */
export async function discardAll(workspace: WorkspaceCx, items: TReviewItem[]): Promise<void> {
	for (const item of items) {
		try {
			// A rename's old side, which its item stands for too, is a deletion
			if (item.from != null) {
				await workspace.revert(item.from, null);
			}
			await (item.isOutside
				? workspace.undoOutsideChange(item.path, item.id)
				: workspace.revert(item.path, item.id));
		} catch (error) {
			tellError(`Couldn't discard ${pageTitle(item.path)}`, error);
		}
	}
}

/** `text` with every `[[link]]`'s target left out, its `#heading` and `|label` kept */
function withoutLinkTargets(text: string): string {
	return text.replace(/\[\[([^\]#|\n]*)([^\]\n]*)\]\]/g, '[[$2]]');
}

async function readText(workspace: WorkspaceCx, path: string): Promise<string | null> {
	return commands.readText(workspace.root, path).catch(() => null);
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
