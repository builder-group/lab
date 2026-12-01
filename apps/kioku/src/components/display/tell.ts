import { errorMessage } from '@/lib';
import { toasts } from './Toast';

/**
 * Shows why a write didn't happen, such as a page that changed outside Kioku and waits for review, so nothing
 * fails silently
 */
export function tellError(title: string, error: unknown): void {
	toasts.add({
		title,
		description: errorMessage(error),
		type: 'error'
	});
}

/** Runs `action` and tells the person when it fails. Resolves to whether it worked. */
export async function tryOrTell(title: string, action: () => Promise<unknown>): Promise<boolean> {
	try {
		await action();
		return true;
	} catch (error) {
		tellError(title, error);
		return false;
	}
}

/**
 * Shows what was just done with an action that takes it back, Undo unless `label` names it otherwise, such as Trash's
 * Restore. The action closes the toast and runs `undo`, and a failure is told under `failure`, such as "Couldn't undo
 * the move". It stays 20 seconds, as Notion's does, so there is time to react, and its timer pauses while it is
 * hovered. Answers the toast's id.
 *
 * `undo` is always a recorded step's undo, so the toast and ⌘Z take back the same thing once: features show it through
 * `DataHistory.toast` for data, and the block chrome for an editor step tied to a change elsewhere. See
 * `docs/decisions/data-undo.md`.
 */
export function toastWithUndo(toast: TUndoToast): string {
	const { title, description, type, label = 'Undo', undo, failure } = toast;
	const id = toasts.add({
		title,
		description,
		type,
		timeout: 20_000,
		actionProps: {
			children: label,
			onClick: () => {
				toasts.close(id);
				void tryOrTell(failure, undo);
			}
		}
	});
	return id;
}

export interface TUndoToast {
	title: string;
	description?: string;
	type?: 'success' | 'warning';
	label?: string;
	undo: () => Promise<unknown>;
	failure: string;
}

/**
 * Copies text, such as a page's path, and says so in a toast naming `what`, or without a toast when the caller shows
 * it was copied, such as a code block's Copied. A failure is always told. Resolves to whether it copied.
 */
export async function copyText(text: string, what?: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		toasts.add({ title: `Couldn't copy ${what ?? 'the text'}`, type: 'error' });
		return false;
	}
	if (what != null) {
		toasts.add({ title: `Copied ${what}`, type: 'success' });
	}
	return true;
}
