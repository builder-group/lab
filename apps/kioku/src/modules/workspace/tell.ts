import { toasts } from '@/components';

/**
 * Shows why a write didn't happen, such as a page that changed outside Kioku and waits for review, so nothing
 * fails silently
 */
export function tellError(title: string, error: unknown): void {
	toasts.add({
		title,
		description: error instanceof Error ? error.message : String(error),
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
