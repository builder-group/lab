import React from 'react';
import { toasts } from '@/components';
import { host } from '@/environment';
import {
	openTargetOf,
	pageTitle,
	tellError,
	type TReviewTarget,
	type WorkspaceCx
} from '../workspace';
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
 * Discards a file's change: one made outside Kioku goes back to your own last text, any other to its last version.
 * A text file's change can be brought back from the toast.
 */
export async function discardChange(workspace: WorkspaceCx, item: TReviewItem): Promise<void> {
	if (item.isOutside) {
		await workspace.undo(item.path);
		return;
	}
	const text =
		item.after != null && isText(item.path) ? await readText(workspace, item.path) : null;
	try {
		await workspace.revert(item.path);
	} catch (error) {
		tellError("Couldn't discard the change", error);
		return;
	}
	toasts.add({
		title: `Discarded changes to ${pageTitle(item.path)}`,
		...(text != null
			? {
					actionProps: {
						children: 'Undo',
						onClick: () => void workspace.restore(item.path, text)
					}
				}
			: {})
	});
}

/** Discards every change not in a version yet, outside ones too */
export async function discardAll(workspace: WorkspaceCx, items: TReviewItem[]): Promise<void> {
	for (const item of items) {
		try {
			await (item.isOutside ? workspace.undo(item.path) : workspace.revert(item.path));
		} catch (error) {
			tellError(`Couldn't discard ${pageTitle(item.path)}`, error);
		}
	}
}

async function readText(workspace: WorkspaceCx, path: string): Promise<string | null> {
	return host.readText(workspace.root, path).catch(() => null);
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
export function reviewKeyOf(e: KeyboardEvent | React.KeyboardEvent): 'keep' | 'discard' | null {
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
