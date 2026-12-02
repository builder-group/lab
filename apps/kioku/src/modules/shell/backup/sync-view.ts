import type { SyncStatus } from '@/environment';
import { relativeTime } from '@/lib';
import { ownerPath, type TSyncState } from '../../workspace';

/**
 * How syncing stands, in the words History's backup badge, the workspace menu and Settings › Backup use: backed up,
 * syncing, offline and trying again on its own, or needing the person, with what they need to do. `null` without a
 * backup.
 */
export function syncView(
	state: TSyncState,
	status: SyncStatus,
	backedUpAt: number | null,
	now: number,
	pageTitle: (path: string) => string
): TSyncView | null {
	if (status.remote == null) {
		return null;
	}
	const remote = status.remote;
	const waiting =
		status.ahead > 0
			? `${status.ahead} ${status.ahead === 1 ? 'version waits' : 'versions wait'} to be backed up.`
			: null;
	const needs = (need: TSyncNeed, detail: string, action: string): TSyncView => ({
		tone: 'needs',
		need,
		label: 'Needs you',
		when: null,
		at: null,
		detail,
		action
	});
	switch (state.kind) {
		case 'syncing':
			return {
				tone: 'syncing',
				need: null,
				label: 'Syncing…',
				when: null,
				at: null,
				detail: remote,
				action: null
			};
		case 'offline':
			return {
				tone: 'offline',
				need: null,
				label: 'Offline, will retry',
				when: null,
				at: null,
				detail: [state.message, waiting].filter((s) => s != null).join(' '),
				action: 'Retry'
			};
		case 'conflict':
			return needs(
				'conflict',
				`${state.files} ${state.files === 1 ? 'page' : 'pages'} changed on this Mac and on another device. Choose what to keep.`,
				'Choose'
			);
		case 'unsaved':
			return needs(
				'unsaved',
				`${titles(state.paths, pageTitle)} changed on another device too. Save a version here so both come together.`,
				'Save version'
			);
		case 'review':
			return needs(
				'review',
				`${titles(state.paths, pageTitle)} changed outside Kioku and on another device. Review the outside change first.`,
				'Review'
			);
		case 'signIn':
			return needs('signIn', state.message, 'Details');
		case 'failed':
			return needs('failed', state.message, 'Details');
		case 'synced':
		case 'idle': {
			const at = state.kind === 'synced' ? state.at : backedUpAt;
			return {
				tone: 'synced',
				need: null,
				label: at == null && status.ahead > 0 ? 'Not backed up yet' : 'Backed up',
				when: at != null ? relativeTime(at, Math.max(now, at)) : null,
				at,
				detail: waiting ?? remote,
				action: 'Sync now'
			};
		}
	}
}

/** The view's label with its time, "Backed up 2 min ago", where a line has room for both */
export function syncLabel(view: TSyncView): string {
	return view.when != null ? `${view.label} ${view.when}` : view.label;
}

export interface TSyncView {
	tone: 'synced' | 'syncing' | 'offline' | 'needs';
	/** What the person has to do while `tone` is `needs` */
	need: TSyncNeed | null;
	label: string;
	/** When it was last backed up, "2 min ago", which a narrow line shows apart from the label */
	when: string | null;
	/** When it was last backed up, for a short age such as "2m" */
	at: number | null;
	/** The remote, or what happened and what to do */
	detail: string;
	/** A word saying what a click does */
	action: string | null;
}

export type TSyncNeed = 'conflict' | 'unsaved' | 'review' | 'signIn' | 'failed';

/** Pages by title: "Garden plan", "Garden plan and Budget", "Garden plan and 3 more" */
function titles(paths: string[], pageTitle: (path: string) => string): string {
	const names = paths.map((path) => pageTitle(ownerPath(path)));
	if (names.length <= 2) {
		return names.join(' and ');
	}
	return `${names[0]} and ${names.length - 1} more`;
}
