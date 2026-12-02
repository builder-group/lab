import type { AgentEdit, FileChange } from '@/environment';
import { isSameReview, type TReviewTarget } from '../workspace';
import type { TAuthor } from './authors';

/** One changed file not in a version yet, as Changes lists it */
export interface TReviewItem {
	target: TReviewTarget;
	path: string;
	/** For a renamed or moved file, the path it had in the last version */
	from: string | null;
	/** For a deleted, renamed or moved page, its title in the last version */
	baseTitle: string | null;
	status: TReviewStatus;
	/** Who changed it, agents first: an agent, you, or something outside Kioku */
	authors: TAuthor[];
	/** The agent sessions whose writes are in it */
	agents: AgentEdit[];
	isOutside: boolean;
	/** Blob id of the file the review shows, `null` when it is deleted, which Discard acts on only while it is still that */
	id: string | null;
	/** Blob specs of the text before and after, `null` for a side that doesn't exist; `disk:` reads the file */
	before: string | null;
	after: string | null;
	/** Changes whenever either text does, so what was loaded reloads */
	revision: string;
}

/** What happens to the file, shown in words: New, Edited, Deleted or Renamed */
export type TReviewStatus = 'added' | 'modified' | 'deleted' | 'renamed';

/**
 * Every change not in a version yet, by path, a rename as one item under its new path. `user` is the name your
 * versions are saved under.
 */
export function reviewItems(changes: FileChange[], user: string): TReviewItem[] {
	const paths = new Set(changes.map((change) => change.path));
	return (
		changes
			// The old side of a rename shows in the new side's item
			.filter((change) => change.renamedTo == null || !paths.has(change.renamedTo))
			.map((change) => changeItem(change, user, paths))
			.sort((a, b) => a.path.localeCompare(b.path))
	);
}

/** The item a review shows, `null` once it was discarded, kept or saved */
export function findItem(items: TReviewItem[], target: TReviewTarget): TReviewItem | null {
	return items.find((i) => isSameReview(i.target, target)) ?? null;
}

/** How many files changed outside Kioku wait for the person to keep or discard them */
export function outsideCount(items: TReviewItem[]): number {
	return items.filter((i) => i.isOutside).length;
}

function changeItem(change: FileChange, user: string, paths: Set<string>): TReviewItem {
	const isOutside = change.origin === 'outside';
	const from =
		change.renamedFrom != null && paths.has(change.renamedFrom) ? change.renamedFrom : null;
	return {
		target: { kind: isOutside ? 'outside' : 'change', path: change.path },
		path: change.path,
		from,
		baseTitle: change.baseTitle ?? null,
		status: from != null ? 'renamed' : change.state,
		authors: changeAuthors(change, user),
		agents: change.agents ?? [],
		isOutside,
		id: change.id,
		before: change.base,
		after: change.state === 'deleted' ? null : `disk:${change.path}`,
		revision: `${change.base}:${change.id}`
	};
}

/**
 * Who changed a file: something outside Kioku, or the agents that wrote it, then you when the file differs from what
 * every agent last wrote, or else only you
 */
function changeAuthors(change: FileChange, user: string): TAuthor[] {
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
