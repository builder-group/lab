import type { TChange, TChangeSet, TFileSuggestion } from '@/environment';
import { isSameReview, type TReviewTarget } from '../workspace/review-place';

/** What the Changes list shows, in its order: each agent change set, then outside changes, then your own edits */
export type TReviewGroup =
	| { kind: 'agent'; set: TChangeSet; items: TReviewItem[] }
	| { kind: 'outside'; items: TReviewItem[] }
	| { kind: 'yours'; items: TReviewItem[] };

/** One changed file in the Changes list */
export interface TReviewItem {
	target: TReviewTarget;
	path: string;
	status: TReviewStatus;
	/** Blob specs of the text before and after, `null` for a side that doesn't exist; `disk:` reads the file */
	before: string | null;
	after: string | null;
	/** Changes whenever either text does, so what was loaded reloads */
	revision: string;
}

/** What happens to the file, beside its counts */
export type TReviewStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export function reviewGroups(sets: TChangeSet[], changes: TChange[]): TReviewGroup[] {
	const groups: TReviewGroup[] = [];
	for (const set of sets) {
		const items = set.files
			.filter((file) => file.status === 'pending')
			.map((file) => suggestionItem(set, file));
		if (items.length > 0) {
			groups.push({ kind: 'agent', set, items });
		}
	}
	const outside = changes.filter((c) => c.origin === 'outside').map(changeItem);
	if (outside.length > 0) {
		groups.push({ kind: 'outside', items: outside });
	}
	const yours = changes.filter((c) => c.origin === 'you').map(changeItem);
	if (yours.length > 0) {
		groups.push({ kind: 'yours', items: yours });
	}
	return groups;
}

/** The item a review shows, `null` once it was kept, undone or saved */
export function findItem(groups: TReviewGroup[], target: TReviewTarget): TReviewItem | null {
	for (const group of groups) {
		const item = group.items.find((i) => isSameReview(i.target, target));
		if (item != null) {
			return item;
		}
	}
	return null;
}

/** The first item still waiting for you: an agent's suggestion or an outside change */
export function nextToReview(groups: TReviewGroup[]): TReviewItem | null {
	return groups.find((g) => g.kind !== 'yours')?.items[0] ?? null;
}

/** How many files wait for you: agent suggestions and outside changes */
export function toReviewCount(groups: TReviewGroup[]): number {
	return groups.reduce((sum, g) => sum + (g.kind === 'yours' ? 0 : g.items.length), 0);
}

function suggestionItem(set: TChangeSet, file: TFileSuggestion): TReviewItem {
	return {
		target: { kind: 'suggestion', set: set.id, path: file.path },
		path: file.path,
		status: SUGGESTION_STATUS[file.operation],
		before: file.base,
		after: file.proposed,
		revision: `${file.base}:${file.proposed}`
	};
}

function changeItem(change: TChange): TReviewItem {
	return {
		target: { kind: change.origin === 'you' ? 'yours' : 'outside', path: change.path },
		path: change.path,
		status: change.state,
		before: change.base,
		after: change.state === 'deleted' ? null : `disk:${change.path}`,
		revision: `${change.base}:${change.id}`
	};
}

const SUGGESTION_STATUS: Record<TFileSuggestion['operation'], TReviewStatus> = {
	edit: 'modified',
	create: 'added',
	delete: 'deleted',
	rename: 'renamed'
};
