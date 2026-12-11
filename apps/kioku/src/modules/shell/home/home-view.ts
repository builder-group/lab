import type { PageCard, WorkspaceGlimpse } from '@/environment';
import { folderName } from '@/lib';
import type { TRecentPage } from '../../workspace';

/**
 * What Home knows of a remembered workspace: still reading, read, or not there any more. `isShownLast` marks a glimpse
 * Home showed the last time, kept until this time's read answers.
 */
export type TGlimpseState =
	| { status: 'loading' }
	| { status: 'ready'; glimpse: WorkspaceGlimpse; isShownLast?: boolean }
	| { status: 'gone' };

/** A page in Home's Recent, with the workspace it is in; its card `null` until its workspace's read answers */
export interface THomeRecent {
	workspace: string;
	path: string;
	card: PageCard | null;
}

/**
 * Home's Recent: the pages visited last in `workspaces`, those Home lists, newest first, `limit` at most, each as its
 * workspace's glimpse read it. A page its workspace's glimpse doesn't know yet keeps its place with no card until the
 * read answers, so Recent and the workspaces below it show at once and nothing moves as the cards come. A page that is
 * gone, of a gone workspace or of one Home no longer lists, is left out.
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
			state?.status === 'ready' ? state.glimpse.pages.find((p) => p.path === path) : undefined;
		const isReading =
			state == null ||
			state.status === 'loading' ||
			(state.status === 'ready' && state.isShownLast === true);
		if (card != null || isReading) {
			out.push({ workspace, path, card: card ?? null });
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

/** A workspace's name as Home shows it: the one its glimpse read, else its folder's while it reads or is gone */
export function glimpseName(state: TGlimpseState | undefined, path: string): string {
	return state?.status === 'ready' ? state.glimpse.name : folderName(path);
}
