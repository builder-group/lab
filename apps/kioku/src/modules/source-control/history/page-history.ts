import { commands } from '@/environment';
import type { WorkspaceCx } from '../../workspace';
import { reviewItems } from '../review-items';

/**
 * Opens the newest entry of a database's history in the review tab, so "Edited …" on a database shows the edit it
 * names: its change not in a version yet, or else its last version. A page's opens in its panel instead.
 */
export async function openLatestEdit(workspace: WorkspaceCx, path: string): Promise<void> {
	const items = reviewItems(workspace.versions.$changes.get(), workspace.info.user);
	const waiting = items.find((i) => i.path === path);
	if (waiting != null) {
		workspace.tabs.openReview(waiting.target);
		return;
	}
	const [latest] = await commands.versions(workspace.root, path, null, 1);
	if (latest != null) {
		workspace.tabs.openReview({ kind: 'version', id: latest.id, path, message: latest.message });
	}
}
