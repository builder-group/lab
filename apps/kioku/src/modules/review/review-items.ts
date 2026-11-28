import type { AgentEdit, FileChange } from '@/environment';
import { isSameReview, type TReviewTarget } from '../workspace/review-place';
import type { TAuthor } from './authors';

/** One changed file not in a version yet, as Changes lists it */
export interface TReviewItem {
	target: TReviewTarget;
	path: string;
	status: TReviewStatus;
	/** Who changed it, agents first: an agent, you, or something outside Kioku */
	authors: TAuthor[];
	/** The agent sessions whose writes are in it */
	agents: AgentEdit[];
	isOutside: boolean;
	/** Blob specs of the text before and after, `null` for a side that doesn't exist; `disk:` reads the file */
	before: string | null;
	after: string | null;
	/** Changes whenever either text does, so what was loaded reloads */
	revision: string;
}

/** What happens to the file, VS Code's status letter */
export type TReviewStatus = 'added' | 'modified' | 'deleted' | 'renamed';

/** Every change not in a version yet, by path. `user` is the name your versions are saved under. */
export function reviewItems(changes: FileChange[], user: string): TReviewItem[] {
	return changes
		.map((change) => changeItem(change, user))
		.sort((a, b) => a.path.localeCompare(b.path));
}

/** The item a review shows, `null` once it was discarded, kept or saved */
export function findItem(items: TReviewItem[], target: TReviewTarget): TReviewItem | null {
	return items.find((i) => isSameReview(i.target, target)) ?? null;
}

/** How many files changed outside Kioku wait for the person to keep or discard them */
export function outsideCount(items: TReviewItem[]): number {
	return items.filter((i) => i.isOutside).length;
}

function changeItem(change: FileChange, user: string): TReviewItem {
	const isOutside = change.origin === 'outside';
	return {
		target: { kind: isOutside ? 'outside' : 'change', path: change.path },
		path: change.path,
		status: change.state,
		authors: changeAuthors(change, user),
		agents: change.agents ?? [],
		isOutside,
		before: change.base,
		after: change.state === 'deleted' ? null : `disk:${change.path}`,
		revision: `${change.base}:${change.id}`
	};
}

/**
 * Who changed a file: something outside Kioku, or the agents that wrote it, then you when the file differs from what
 * every agent last wrote, or else only you
 */
export function changeAuthors(change: FileChange, user: string): TAuthor[] {
	if (change.origin === 'outside') {
		return [{ kind: 'outside' }];
	}
	const you: TAuthor = { kind: 'you', name: user };
	const edits = change.agents ?? [];
	if (!edits.length) {
		return [you];
	}
	const agents = edits.map((edit): TAuthor => ({
		kind: 'agent',
		name: edit.agent,
		session: edit.session
	}));
	const isAgentsText = edits.some((edit) => edit.written === change.id);
	return isAgentsText ? agents : [...agents, you];
}
