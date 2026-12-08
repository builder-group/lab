import type { PageCard, WorkspaceGlimpse } from '@/environment';
import type { TRecentPage } from '../../workspace';

/** What Home knows of a remembered workspace: still reading, read, or not there any more */
export type TGlimpseState =
	{ status: 'loading' } | { status: 'ready'; glimpse: WorkspaceGlimpse } | { status: 'gone' };

/** A page in Home's Recent, with the workspace it is in */
export interface THomeRecent {
	workspace: string;
	card: PageCard;
}

/**
 * Home's Recent: the pages visited last in `workspaces`, those Home lists, newest first, `limit` at most, each as its
 * workspace's glimpse read it. A page that is gone, of a workspace not read yet or of one Home no longer lists, is
 * left out.
 */
export function homeRecents(
	recent: readonly TRecentPage[],
	workspaces: readonly string[],
	glimpses: Readonly<Record<string, TGlimpseState>>,
	limit: number
): THomeRecent[] {
	const out: THomeRecent[] = [];
	for (const { workspace, path } of recent) {
		if (!workspaces.includes(workspace)) {
			continue;
		}
		const state = glimpses[workspace];
		const card =
			state?.status === 'ready' ? state.glimpse.pages.find((p) => p.path === path) : null;
		if (card != null) {
			out.push({ workspace, card });
		}
		if (out.length === limit) {
			break;
		}
	}
	return out;
}

/** The page a workspace's card shows in small: the one visited last there, else the one edited last */
export function previewPage(glimpse: WorkspaceGlimpse): PageCard | null {
	return glimpse.pages[0] ?? glimpse.latest;
}

/**
 * A folder's path as Finder writes one, from the home folder as `~/Notes`, split where a card cuts it: the folders it
 * sits in, which give way first, and its own name, which shows as long as there is room
 */
export function splitPath(path: string): { folders: string; name: string } {
	const short = path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~');
	const at = short.lastIndexOf('/');
	return at <= 0
		? { folders: '', name: short }
		: { folders: short.slice(0, at), name: short.slice(at) };
}
