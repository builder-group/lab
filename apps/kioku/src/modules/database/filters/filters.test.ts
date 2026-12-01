import { describe, expect, it } from 'vitest';
import type { TView } from '../database';
import { filterRoot } from './filters';

const BASE: TView = { name: 'Inbox', filters: [], sorts: [] };

describe('filter groups', () => {
	it('should read a plain list as And and a lone any group as Or', () => {
		const and: TView = { ...BASE, filters: [{ property: 'Status', op: 'is', value: 'Done' }] };
		expect(filterRoot(and)).toEqual({ conjunction: 'all', items: and.filters });
		const or: TView = {
			...BASE,
			groups: [{ any: [{ property: 'Status', op: 'is_empty', value: null }] }]
		};
		expect(filterRoot(or)).toEqual({
			conjunction: 'any',
			items: [{ property: 'Status', op: 'is_empty', value: null }]
		});
	});
});
