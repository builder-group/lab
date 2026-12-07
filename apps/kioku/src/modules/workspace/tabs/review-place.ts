import type { Version } from '@/environment';
import { ownerPath } from '../page-file';

/**
 * A change shown in a review tab: a file's change not in a version yet, by you, an agent or something outside Kioku,
 * a saved version, with all its files when `path` is `null`, or a file this Mac and another device both changed, the
 * first one waiting when `path` is `null`
 */
export type TReviewTarget =
	| { kind: 'change'; path: string }
	| { kind: 'version'; id: string; path: string | null; message: string }
	| { kind: 'conflict'; path: string | null };

/** The review of `version`, of its file at `path` or of all its files for `null` */
export function versionTarget(version: Version, path: string | null): TReviewTarget {
	return { kind: 'version', id: version.id, path, message: version.message };
}

/**
 * A tab shows a page or database by its path, or a review by this place. Paths are relative and never start with
 * `review:`, so the two can't be confused, and a tab's history and saved tabs stay plain strings.
 */
export function reviewPlace(target: TReviewTarget): string {
	// Fields in one order, so the same review is always the same place
	const fields =
		target.kind === 'version'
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

/**
 * A review tab's title: "Changes: Garden plan", "History: Garden plan" for a version of it, or a version's message. A
 * database's change is named by the database.
 */
export function reviewTitle(target: TReviewTarget, pageTitle: (path: string) => string): string {
	if (target.kind === 'conflict') {
		return target.path == null
			? 'Changed on both devices'
			: `Both devices: ${pageTitle(ownerPath(target.path))}`;
	}
	if (target.path == null) {
		return target.kind === 'version' ? `Version: ${target.message}` : 'Changes';
	}
	return `${target.kind === 'version' ? 'History' : 'Changes'}: ${pageTitle(ownerPath(target.path))}`;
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
		case 'change':
			return typeof path === 'string';
		case 'conflict':
			return path === null || typeof path === 'string';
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
