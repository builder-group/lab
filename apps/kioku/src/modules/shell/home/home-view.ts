import type { PageCard, WorkspaceGlimpse } from '@/environment';
import { folderName } from '@/lib';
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

/**
 * Whether every workspace a page of `recent` is in has been read, so Home shows Recently visited with the workspaces'
 * cards at once, rather than above them a moment later, moving them under the pointer
 */
export function areRecentsRead(
	recent: readonly TRecentPage[],
	workspaces: readonly string[],
	glimpses: Readonly<Record<string, TGlimpseState>>
): boolean {
	return recent.every(
		({ workspace }) =>
			!workspaces.includes(workspace) ||
			(glimpses[workspace] != null && glimpses[workspace].status !== 'loading')
	);
}

/** The page a workspace's card shows in small: the one visited last there, else the one edited last */
export function previewPage(glimpse: WorkspaceGlimpse): PageCard | null {
	return glimpse.pages[0] ?? glimpse.latest;
}

/** A workspace's name as Home shows it: the one its glimpse read, else its folder's while it reads or is gone */
export function glimpseName(state: TGlimpseState | undefined, path: string): string {
	return state?.status === 'ready' ? state.glimpse.name : folderName(path);
}
