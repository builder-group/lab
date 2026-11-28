import { describe, expect, it } from 'vitest';
import type { TChange, TChangeSet, TVersion } from '@/environment';
import { agentHue, versionAuthors } from './authors';
import { findItem, nextToReview, reviewGroups, toReviewCount } from './review-items';

const SET: TChangeSet = {
	id: 's1',
	agent: 'Claude Code',
	session: 's1',
	title: 'Tidy notes',
	created: 0,
	updated: 0,
	files: [
		{
			path: 'A.md',
			operation: 'edit',
			base: 'b1',
			proposed: 'p1',
			reason: 'Clearer',
			status: 'pending',
			partlyKept: false
		},
		{
			path: 'B.md',
			operation: 'create',
			base: null,
			proposed: 'p2',
			reason: 'New',
			status: 'kept',
			partlyKept: false
		}
	]
};

const CHANGES: TChange[] = [
	{ path: 'Mine.md', state: 'modified', origin: 'you', base: 'HEAD:Mine.md', id: 'm1' },
	{ path: 'Gone.md', state: 'deleted', origin: 'outside', base: 'HEAD:Gone.md', id: null }
];

describe('reviewGroups function', () => {
	it('should list agent sets, then outside changes, then your edits, with only pending files', () => {
		const groups = reviewGroups([SET], CHANGES);

		expect(groups.map((g) => g.kind)).toEqual(['agent', 'outside', 'yours']);
		expect(groups[0]?.items.map((i) => i.path)).toEqual(['A.md']);
		expect(groups[1]?.items[0]).toMatchObject({ status: 'deleted', after: null });
		expect(groups[2]?.items[0]).toMatchObject({ after: 'disk:Mine.md', before: 'HEAD:Mine.md' });
		expect(toReviewCount(groups)).toBe(2);
	});

	it('should find an item by its review and say what is next', () => {
		const groups = reviewGroups([SET], CHANGES);

		expect(findItem(groups, { kind: 'suggestion', set: 's1', path: 'A.md' })?.path).toBe('A.md');
		expect(findItem(groups, { kind: 'suggestion', set: 's1', path: 'B.md' })).toBeNull();
		expect(nextToReview(reviewGroups([], CHANGES))?.path).toBe('Gone.md');
		expect(nextToReview(reviewGroups([], [CHANGES[0] as TChange]))).toBeNull();
	});
});

describe('authors', () => {
	it('should credit a version to its agents first and to you when you saved it', () => {
		const version: TVersion = {
			id: 'v1',
			message: 'Edit A',
			author: 'Benno',
			time: 0,
			agents: ['Claude Code'],
			files: [],
			fileCount: 0
		};

		expect(versionAuthors(version, 'Benno')).toEqual([
			{ kind: 'agent', name: 'Claude Code' },
			{ kind: 'you', name: 'Benno' }
		]);
		expect(versionAuthors({ ...version, agents: [] }, 'Kioku')).toEqual([
			{ kind: 'person', name: 'Benno' }
		]);
		expect(agentHue('Claude Code')).toBe(agentHue('Claude Code'));
	});
});
