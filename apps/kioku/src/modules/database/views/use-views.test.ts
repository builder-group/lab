import { describe, expect, it } from 'vitest';
import type { DatabaseEdit } from '@/environment';
import { DEFAULT_VIEW, type TView } from '../database';
import { viewPatch, withEdit } from './use-views';

// Note: Rust writes the edits into database.yaml (`database::edit` and its tests); these tests cover what the
// window sends

describe('view edits', () => {
	it('should send only the settings a change makes, a setting taken out as null', () => {
		const before: TView = {
			...DEFAULT_VIEW,
			groupBy: { property: 'Status', hideEmpty: false },
			columns: ['Status']
		};
		const after: TView = {
			...before,
			sorts: [{ property: 'Rating', direction: 'descending' }],
			groupBy: null
		};
		expect(viewPatch(before, after)).toEqual({
			sorts: [{ property: 'Rating', direction: 'descending' }],
			groupBy: null
		});
		expect(viewPatch(before, { ...before })).toEqual({});
	});

	it('should join changes of one view while they wait, following its new name', () => {
		const renamed: DatabaseEdit = { kind: 'setView', name: 'All', patch: { name: 'Books' } };
		const sorted: DatabaseEdit = {
			kind: 'setView',
			name: 'Books',
			patch: { sorts: [{ property: 'Rating', direction: 'ascending' }] }
		};
		expect(withEdit([renamed], sorted)).toEqual([
			{
				kind: 'setView',
				name: 'All',
				patch: { name: 'Books', sorts: [{ property: 'Rating', direction: 'ascending' }] }
			}
		]);
		// Another view's change, or one after a view was added, waits its turn
		const added: DatabaseEdit = { kind: 'addView', name: 'Board', like: null, patch: {} };
		expect(withEdit([renamed, added], sorted)).toEqual([renamed, added, sorted]);
	});
});
