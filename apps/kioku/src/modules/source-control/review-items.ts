import type { AgentEdit, FileChange, VersionFile } from '@/environment';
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
	/** Who changed it, agents and outside Kioku first, then you */
	authors: TAuthor[];
	/** The agent sessions and outside changes whose writes are in it */
	agents: AgentEdit[];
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

/** What a version did to one of its files */
export function fileStatus(file: VersionFile): TReviewStatus {
	return file.from != null ? 'renamed' : file.state;
}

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

function changeItem(change: FileChange, user: string, paths: Set<string>): TReviewItem {
	const from =
		change.renamedFrom != null && paths.has(change.renamedFrom) ? change.renamedFrom : null;
	return {
		target: { kind: 'change', path: change.path },
		path: change.path,
		from,
		baseTitle: change.baseTitle ?? null,
		status: from != null ? 'renamed' : change.state,
		authors: changeAuthors(change, user),
		agents: change.agents ?? [],
		id: change.id,
		before: change.base,
		after: change.state === 'deleted' ? null : `disk:${change.path}`,
		revision: `${change.base}:${change.id}`
	};
}

/**
 * Who changed a file: the agents and outside changes credited with it, then you when your own edits are in it too,
 * before, between or after theirs, as Rust works out (`hasYours`), or else only you
 */
function changeAuthors(change: FileChange, user: string): TAuthor[] {
	const you: TAuthor = { kind: 'you', name: user };
	const edits = change.agents ?? [];
	if (!edits.length) {
		return [you];
	}
	const agents = edits.map(creditAuthor);
	return change.hasYours ? [...agents, you] : agents;
}

/** The names of the agents and outside changes credited with a file, "Claude Code and Outside Kioku" */
export function creditedNames(item: TReviewItem): string {
	return [
		...new Set(item.agents.map((edit) => (edit.outside ? 'Outside Kioku' : edit.agent)))
	].join(' and ');
}

/**
 * Whether Discard takes out only the credited change of a file and keeps yours: an agent or outside change with your
 * own edits beside it
 */
export function isMixed(item: TReviewItem): boolean {
	return item.agents.length > 0 && item.authors.some((author) => author.kind === 'you');
}

/** The author of a credit: an agent's session, or something outside Kioku */
function creditAuthor(edit: AgentEdit): TAuthor {
	return edit.outside
		? { kind: 'outside' }
		: { kind: 'agent', name: edit.agent, session: edit.session };
}

/** Files whose change shows as text; images and other attachments don't */
export function isText(path: string): boolean {
	return /\.(md|markdown|ya?ml|txt|json|csv)$/i.test(path) || !/\.[^/]+$/.test(path);
}
