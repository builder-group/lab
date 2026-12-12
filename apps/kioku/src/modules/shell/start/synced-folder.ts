import { toasts } from '@/components';
import type { WorkspaceCx } from '../../workspace';

/**
 * Warns when the workspace is in a folder another app syncs on its own, such as iCloud Drive (`syncedBy`): that app
 * can move a page off the Mac while Kioku lists it and rewrites files and git's records while Kioku writes them
 */
export function warnIfSynced(cx: WorkspaceCx): void {
	const app = cx.info.syncedBy;
	if (app == null) {
		return;
	}
	toasts.add({
		type: 'warning',
		title: `${cx.info.name} is in ${app}`,
		description: `${app} syncs this folder on its own, and can move pages off this Mac or change them while Kioku saves them and their versions. Quit Kioku, move the folder out of ${app}, such as into your home folder, and open it there. To keep a copy elsewhere, back it up from Kioku, such as to GitHub.`
	});
}
