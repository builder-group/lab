import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { withViews, type TView } from './database';
import { countConditions, filterRoot, withFilterRoot } from './filters';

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

	it('should write Or with a nested And group back to YAML that reads like Notion', () => {
		// Prepare
		const view = withFilterRoot(BASE, {
			conjunction: 'any',
			items: [
				{ property: 'Status', op: 'is_empty', value: null },
				{
					all: [
						{ property: 'Status', op: 'in_group', value: 'doing' },
						{ property: 'Name', op: 'contains', value: '<<' }
					]
				}
			]
		});

		// Act
		const text = withViews('properties: []\n', [view], []);

		// Assert
		expect(text).toContain(
			'filter:\n      - any:\n          - property: Status\n            is_empty: true'
		);
		expect((parse(text) as { views: unknown[] }).views[0]).toEqual({
			name: 'Inbox',
			filter: [
				{
					any: [
						{ property: 'Status', is_empty: true },
						{
							all: [
								{ property: 'Status', in_group: 'doing' },
								{ property: 'Name', contains: '<<' }
							]
						}
					]
				}
			]
		});
		expect(countConditions(view)).toBe(3);
	});

	it('should keep conditions as a plain list under And', () => {
		const view = withFilterRoot(
			{ ...BASE, groups: [{ any: [] }] },
			{ conjunction: 'all', items: [{ property: 'Status', op: 'is', value: 'Done' }] }
		);
		expect(view).toEqual({
			...BASE,
			filters: [{ property: 'Status', op: 'is', value: 'Done' }]
		});
	});
});
