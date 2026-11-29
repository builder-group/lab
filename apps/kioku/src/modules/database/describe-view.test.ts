import { describe, expect, it } from 'vitest';
import type { TProperty, TView } from './database';
import { describeEmbed, describeFilter, describeSchemaChange, describeView } from './describe-view';
import { parseEmbed } from './embed';
import { testSchema } from './test-schema';

const PROPERTIES: TProperty[] = [
	{
		name: 'Status',
		type: 'status',
		options: ['Not started', 'Done'],
		groups: { 'Not started': 'todo', 'Done': 'done' }
	},
	{ name: 'Date', type: 'date' },
	{ name: 'Rating', type: 'number' }
];

const UPCOMING: TView = {
	name: 'Upcoming',
	type: 'gallery',
	filters: [{ property: 'Date', op: 'within', value: 'next_7_days' }],
	sorts: [{ property: 'Date', descending: true }]
};

// What Rust sends for a database without saved views
const ALL_ROWS: TView = {
	name: 'All',
	type: null,
	filters: [],
	groups: null,
	sorts: [],
	groupBy: null,
	columns: null
};

describe('describeView function', () => {
	it('should say a view like a sentence', () => {
		expect(describeView(UPCOMING, PROPERTIES)).toBe(
			'Gallery · Date is within next 7 days · sorted by Date, newest first'
		);
	});

	it('should word groups, relative days and status groups', () => {
		expect(
			describeFilter(
				{
					any: [
						{ property: 'Date', op: 'on_or_after', value: 'today' },
						{ property: 'Status', op: 'in_group', value: 'done' },
						{ property: 'Rating', op: 'above', value: 3 }
					]
				},
				PROPERTIES
			)
		).toBe('(Date is on or after today or Status is in group Complete or Rating > 3)');
		expect(describeFilter({ property: 'Date', op: 'below', value: '2026-11-27' }, PROPERTIES)).toBe(
			'Date is before 27 Nov 2026'
		);
	});
});

describe('describeEmbed function', () => {
	it('should name the database and view, then what the block sets', () => {
		const spec = parseEmbed(
			'database: Media\nview: Upcoming\ntype: list\nfilter:\n  - property: Status\n    is_empty: true\ngroup_by: none\ncolumns: [Status]'
		);
		expect(describeEmbed(spec, PROPERTIES)).toBe(
			'Media › Upcoming · List · Status is empty · not grouped · shows Status'
		);
	});
});

describe('describeSchemaChange function', () => {
	it('should list added views and changed properties in words', () => {
		const before = testSchema(PROPERTIES, [ALL_ROWS]);
		const after = testSchema(
			PROPERTIES.map((p) =>
				p.name === 'Date'
					? { name: 'Date', type: 'text' }
					: p.name === 'Rating'
						? { ...p, format: 'percent' }
						: p
			),
			[
				{
					name: 'Inbox',
					filters: [{ property: 'Status', op: 'is_empty', value: null }],
					sorts: []
				},
				{ name: 'Active', type: 'list', filters: [], sorts: [] }
			]
		);
		const changes = describeSchemaChange(before, after);
		expect(changes.map((c) => c.label)).toEqual([
			'Changes property Date',
			'Adds views: Inbox, Active'
		]);
		expect(changes[0]).toMatchObject({ before: 'Date (date)', after: 'Date (text)' });
		expect(changes[1]?.items).toEqual([
			{ name: 'Inbox', words: 'Table · Status is empty' },
			{ name: 'Active', words: 'List' }
		]);
	});

	it('should say nothing for an unchanged file or one that breaks it', () => {
		const schema = testSchema(PROPERTIES, [UPCOMING]);
		expect(describeSchemaChange(schema, schema)).toEqual([]);
		const broken = testSchema([], [ALL_ROWS], {
			diagnostics: [{ kind: 'syntax', message: "database.yaml doesn't read as YAML" }]
		});
		expect(describeSchemaChange(schema, broken)).toEqual([]);
	});
});
