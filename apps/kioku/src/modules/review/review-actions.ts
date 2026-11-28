import React from 'react';
import { toasts } from '@/components';
import type { TChangeSet, TFileSuggestion } from '@/environment';
import { applyParts, changeCount, noteMatches, type TSuggestionPart } from '../versions/hunks';
import { openTargetOf, type TReviewTarget, type WorkspaceCx } from '../workspace';
import type { TChangePart } from './diff-rows';
import { keepOrTell } from './keep-or-tell';

/**
 * Keep and Discard for an agent's suggestion for one file: the whole file, or the changes picked by their index.
 * Changes have their own actions only when there is more than one.
 */
export function suggestionActions(
	workspace: WorkspaceCx,
	set: TChangeSet,
	file: TFileSuggestion,
	parts: TSuggestionPart[]
): TSuggestionActions {
	const { versions } = workspace;
	const path = file.path;
	return {
		keep: () =>
			keepOrTell(() => versions.keepSuggestion(set.id, [path]), { versions, set: set.id }),
		discard: () => versions.undoSuggestion(set.id, [path]),
		hasPartActions: changeCount(parts) > 1 && file.operation === 'edit',
		keepParts: (changes) =>
			keepOrTell(() =>
				versions.keepSuggestionPart(
					set.id,
					path,
					applyParts(parts, (i) => changes.includes(i))
				)
			),
		discardParts: (changes) =>
			keepOrTell(() =>
				versions.undoSuggestionPart(
					set.id,
					path,
					applyParts(parts, (i) => !changes.includes(i))
				)
			)
	};
}

export interface TSuggestionActions {
	keep: () => Promise<void>;
	discard: () => Promise<void>;
	hasPartActions: boolean;
	keepParts: (changes: number[]) => Promise<void>;
	discardParts: (changes: number[]) => Promise<void>;
}

/**
 * Keeps a file changed outside Kioku as your own, only while it is still what was reviewed. When it changed again
 * meanwhile, it stays for review with its new diff.
 */
export async function keepOutside(workspace: WorkspaceCx, path: string): Promise<void> {
	const change = workspace.versions.$outside.get().find((c) => c.path === path);
	if (change == null) {
		return;
	}
	const changedAgain = await workspace.versions.keep([change]);
	if (changedAgain.length > 0) {
		toasts.add({
			title: 'It changed again',
			type: 'warning',
			description:
				'The file changed while you reviewed it, so it stays for review with its new diff.'
		});
	}
}

/**
 * Opens a review from the sidebar: in the current tab, or in a new one when that tab's page has edits of yours not in
 * a version yet, so the page stays a tab away; ⌘-click opens it in another tab
 */
export function openReviewFrom(
	workspace: WorkspaceCx,
	target: TReviewTarget,
	e: React.MouseEvent
): void {
	const current = workspace.tabs.$current.get().path;
	const hasUnsavedWork =
		current != null && workspace.versions.$yours.get().some((c) => c.path === current);
	workspace.openReview(
		target,
		e.metaKey ? openTargetOf(e) : hasUnsavedWork ? 'new-tab' : 'current-tab'
	);
}

/**
 * The agent's reasons for changes: the notes whose edits they hold. `fallback` stands in when they have none,
 * such as the file's reason on the page, where no review comment above says it.
 */
export function changeReasons(
	file: TFileSuggestion,
	before: string,
	changes: TChangePart[],
	fallback: string | null
): string[] {
	const reasons = unique(
		(file.notes ?? [])
			.filter((n) => changes.some((part) => noteMatches(n, part, before)))
			.map((n) => n.reason)
	).filter((reason) => reason !== file.reason);
	return reasons.length > 0 || fallback == null ? reasons : [fallback];
}

export function unique(items: string[]): string[] {
	return [...new Set(items)];
}

/**
 * ⌘↵ keeps and ⌘⌫ discards: the focused change, or everything when no change has focus. Ignored while typing,
 * where ⌘⌫ deletes to the line's start.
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
