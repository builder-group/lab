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

/** Copies text, such as a page's path, and says so in a toast */
export function copyText(text: string, what: string): void {
	navigator.clipboard.writeText(text).then(
		() => toasts.add({ title: `Copied ${what}`, type: 'success' }),
		() => toasts.add({ title: `The ${what} couldn't be copied`, type: 'error' })
	);
}
