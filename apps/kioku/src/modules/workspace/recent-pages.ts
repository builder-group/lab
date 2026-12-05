import { deviceRecord, isFiniteNumber, isListOf, isObject, isString } from '@/environment';

/*
 * The pages and databases this device visited lately, across its workspaces, newest first: Home's Recent, and each
 * workspace's slice for ⌘K and the empty tab. Device state in the window's storage, never the workspace's, see
 * docs/decisions/personal-state-stays-on-the-device.md.
 */

/** A page or database visited, by the folder its workspace was opened from and its path there */
export interface TRecentPage {
	workspace: string;
	path: string;
	/** When it was last visited, in milliseconds since 1970 */
	at: number;
}

/** The pages visited last in `workspace`, newest first */
export function recentPagesIn(workspace: string): string[] {
	return recentPages()
		.filter((page) => page.workspace === workspace)
		.map((page) => page.path);
}

/** Every page visited lately, newest first */
export function recentPages(): TRecentPage[] {
	return RECENT_PAGES.read();
}

/** Puts `path` of `workspace` first, and answers that workspace's pages visited last, newest first */
export function visitPage(workspace: string, path: string): string[] {
	const others = recentPages().filter((page) => page.workspace !== workspace || page.path !== path);
	RECENT_PAGES.write([{ workspace, path, at: Date.now() }, ...others].slice(0, LIMIT));
	return recentPagesIn(workspace);
}

// Across every workspace; the oldest go first
const LIMIT = 100;

const RECENT_PAGES = deviceRecord<TRecentPage[]>({
	name: 'recent-pages',
	version: 1,
	is: isListOf(
		(value): value is TRecentPage =>
			isObject(value) &&
			isString(value['workspace']) &&
			isString(value['path']) &&
			isFiniteNumber(value['at'])
	),
	fallback: []
});
