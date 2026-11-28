import { pageTitle } from './page-file';

/**
 * A change shown for review in a tab of its own: an agent's suggestion for a file, a file changed outside Kioku,
 * one of your edits not in a version yet, or a saved version, with all its files when `path` is `null`
 */
export type TReviewTarget =
	| { kind: 'suggestion'; set: string; path: string }
	| { kind: 'outside'; path: string }
	| { kind: 'yours'; path: string }
	| { kind: 'version'; id: string; path: string | null; message: string };

/**
 * A tab shows a page or database by its path, or a review by this place. Paths are relative and never start with
 * `review:`, so the two can't be confused, and a tab's history and saved tabs stay plain strings.
 */
export function reviewPlace(target: TReviewTarget): string {
	// Fields in one order, so the same review is always the same place
	const fields =
		target.kind === 'suggestion'
			? { kind: target.kind, set: target.set, path: target.path }
			: target.kind === 'version'
				? { kind: target.kind, id: target.id, path: target.path, message: target.message }
				: { kind: target.kind, path: target.path };
	return `${REVIEW_PREFIX}${JSON.stringify(fields)}`;
}

export function isReviewPlace(place: string): boolean {
	return place.startsWith(REVIEW_PREFIX);
}

/** The review a tab shows, `null` for a page, a database or a place that doesn't read as a review */
export function parseReviewPlace(place: string | null): TReviewTarget | null {
	if (place == null || !isReviewPlace(place)) {
		return null;
	}
	try {
		const value: unknown = JSON.parse(place.slice(REVIEW_PREFIX.length));
		return isReviewTarget(value) ? value : null;
	} catch {
		return null;
	}
}

/** The same review with its file renamed, for following a rename in tabs */
export function renameReviewPlace(place: string, rename: (path: string) => string): string {
	const target = parseReviewPlace(place);
	if (target?.path == null) {
		return place;
	}
	return reviewPlace({ ...target, path: rename(target.path) });
}

/** A review tab's title: "Review: Garden plan", "History: Garden plan" for a version of it, or a version's message */
export function reviewTitle(target: TReviewTarget): string {
	if (target.path == null) {
		return target.kind === 'version' ? `Version: ${target.message}` : 'Review';
	}
	return `${target.kind === 'version' ? 'History' : 'Review'}: ${pageTitle(target.path)}`;
}

export function isSameReview(a: TReviewTarget | null, b: TReviewTarget | null): boolean {
	return a != null && b != null && reviewPlace(a) === reviewPlace(b);
}

const REVIEW_PREFIX = 'review:';

function isReviewTarget(value: unknown): value is TReviewTarget {
	if (typeof value !== 'object' || value == null) {
		return false;
	}
	const record = value as Record<string, unknown>;
	const path = record['path'];
	switch (record['kind']) {
		case 'suggestion':
			return typeof record['set'] === 'string' && typeof path === 'string';
		case 'outside':
		case 'yours':
			return typeof path === 'string';
		case 'version':
			return (
				typeof record['id'] === 'string' &&
				typeof record['message'] === 'string' &&
				(path === null || typeof path === 'string')
			);
		default:
			return false;
	}
}
