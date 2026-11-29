import { commands } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import { reviewItems } from './review-items';

/**
 * Opens the newest entry of a page's history in the review tab, so "Edited …" shows the edit it names: its change
 * not in a version yet, or else the page's last version
 */
export async function openLatestEdit(workspace: WorkspaceCx, path: string): Promise<void> {
	const items = reviewItems(workspace.versions.$changes.get(), workspace.info.user);
	const waiting = items.find((i) => i.path === path);
	if (waiting != null) {
		workspace.openReview(waiting.target);
		return;
	}
	const [latest] = await commands.versions(workspace.root, path, null, 1);
	if (latest != null) {
		workspace.openReview({ kind: 'version', id: latest.id, path, message: latest.message });
	}
}
