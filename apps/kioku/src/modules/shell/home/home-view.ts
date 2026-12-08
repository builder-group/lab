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
 * A folder's path as Finder writes one in little room: from the home folder as `~/Notes`, and past `max` characters
 * cut in the middle, keeping its start and as many folders of its end as fit, `/private/…/m2/Notes`, the last whole
 * when it can be, else cut in its own middle
 */
export function shortPath(path: string, max = SHORT_PATH): string {
	const short = path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~');
	if (short.length <= max) {
		return short;
	}
	const parts = short.split('/');
	const head = parts[0] === '' ? `/${parts[1] ?? ''}` : (parts[0] ?? '');
	const rest = parts.slice(parts[0] === '' ? 2 : 1);
	let tail = '';
	for (let i = rest.length - 1; i >= 1; i--) {
		const next = tail === '' ? (rest[i] ?? '') : `${rest[i] ?? ''}/${tail}`;
		if (`${head}/…/${next}`.length > max) {
			break;
		}
		tail = next;
	}
	if (tail === '') {
		const last = rest.at(-1) ?? '';
		const room = Math.max(4, max - head.length - 3);
		const start = Math.ceil((room - 1) / 2);
		return `${head}/…/${last.slice(0, start)}…${last.slice(last.length - (room - 1 - start))}`;
	}
	return `${head}/…/${tail}`;
}

// About what a workspace's card fits in its narrowest at 11pt
const SHORT_PATH = 34;
