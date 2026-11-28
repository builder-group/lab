import { toasts } from '@/components';
import { SuggestionError, type VersionsCx } from '../versions/VersionsCx';

/**
 * Runs a keep, telling the person why when a change couldn't be kept, such as an overlap with their edits. With
 * `onTop`, a suggestion that conflicts with another change set's kept one can be kept on top from the toast.
 */
export async function keepOrTell(
	keep: () => Promise<void>,
	onTop?: { versions: VersionsCx; set: string }
): Promise<void> {
	try {
		await keep();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		// Note: changes.rs ON_TOP_HINT
		const canKeepOnTop =
			onTop != null && error instanceof SuggestionError && message.includes('Keep it on top');
		toasts.add({
			title: "Couldn't keep a change",
			type: 'error',
			description: message,
			...(canKeepOnTop
				? {
						timeout: 0,
						actionProps: {
							children: 'Keep on top',
							onClick: () => void keepOnTop(onTop.versions, onTop.set, error.path)
						}
					}
				: {})
		});
	}
}

async function keepOnTop(versions: VersionsCx, set: string, path: string): Promise<void> {
	let isKept = true;
	await keepOrTell(async () => {
		isKept = await versions.keepSuggestionOnTop(set, path);
	});
	if (!isKept) {
		toasts.add({
			title: 'Shown against the page as it is now',
			type: 'warning',
			description:
				'It changes the same lines as what you kept, so review it again: each change shows what it would replace.'
		});
	}
}
