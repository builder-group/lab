import { describe, expect, it } from 'vitest';
import type { TProperty, TView } from '../database';
import { chipWords, pillText } from '../filters/filter-words';
import { testSchema } from '../test-schema';
import {
	describeFilter,
	describeSchemaChange,
	describeView,
	describeViewBlock
} from './describe-view';
import type { TViewBlockSpec } from './view-block';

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
	sorts: [{ property: 'Date', direction: 'descending' }]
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
			'Date is before Nov 27, 2026'
		);
	});
});

describe('describeViewBlock function', () => {
	it('should name the database and view, then what the block sets', () => {
		const spec: TViewBlockSpec = {
			database: 'Media',
			view: 'Upcoming',
			own: {
				type: 'list',
				filters: [{ property: 'Status', op: 'is_empty', value: null }],
				groupBy: null,
				columns: ['Status']
			},
			problems: []
		};
		expect(describeViewBlock(spec, PROPERTIES)).toBe(
			'Media › Upcoming · List · Status is empty · not grouped · shows Status'
		);
	});
});

describe('describeSchemaChange function', () => {
	it('should say each change of a view on its own line, such as a filter added', () => {
		const before = testSchema(PROPERTIES, [UPCOMING]);
		const after = testSchema(PROPERTIES, [
			{
				...UPCOMING,
				filters: [...UPCOMING.filters, { property: 'Status', op: 'is', value: 'Done' }],
				sorts: [{ property: 'Date', direction: 'ascending' }]
			}
		]);

		const changes = describeSchemaChange(before, after);

		expect(changes).toEqual([
			{
				label: 'View “Upcoming”',
				details: [
					{ label: 'Filter added', before: null, after: 'Status is Done' },
					{ label: 'Sort changed', before: 'Date, newest first', after: 'Date, oldest first' }
				]
			}
		]);
	});

	it('should say a view’s columns were resized', () => {
		const before = testSchema(PROPERTIES, [{ ...UPCOMING, widths: { title: 240 } }]);
		const after = testSchema(PROPERTIES, [{ ...UPCOMING, widths: { title: 240, Date: 180 } }]);

		expect(describeSchemaChange(before, after)).toEqual([
			{
				label: 'View “Upcoming”',
				details: [{ label: 'Column widths changed', before: null, after: null }]
			}
		]);
	});

	it('should say what a row’s page hides and the order it lists its properties in', () => {
		const before = testSchema(PROPERTIES);
		const after = testSchema(PROPERTIES, undefined, {
			page: [
				{ name: 'Rating', visibility: 'hide' },
				{ name: 'Status', visibility: 'show' },
				{ name: 'Date', visibility: 'show' }
			]
		});

		expect(describeSchemaChange(before, after)).toEqual([
			{
				label: 'Properties on a page',
				details: [
					{
						label: 'Order changed',
						before: 'Status, Date, Rating',
						after: 'Rating, Status, Date'
					},
					{ label: 'Rating changed', before: 'Always show', after: 'Always hide' }
				]
			}
		]);
	});

	it('should name added, renamed and removed properties, views and options', () => {
		const before = testSchema(PROPERTIES, [UPCOMING, { name: 'Old', filters: [], sorts: [] }]);
		const after = testSchema(
			[
				...PROPERTIES.map((p) =>
					p.name === 'Status' ? { ...p, options: ['Not started', 'Done', 'Dropped'] } : p
				),
				{ name: 'Mood', type: 'select', options: ['Calm', 'Tense'] }
			],
			[{ ...UPCOMING, name: 'This Week' }]
		);

		const changes = describeSchemaChange(before, after);

		expect(changes.map((c) => c.label)).toEqual([
			'Property “Mood” added',
			'Property “Status”',
			'View “Upcoming” renamed to “This Week”',
			'View “Old” removed'
		]);
		expect(changes[0]?.details).toEqual([
			{ label: '', before: null, after: 'select: Calm, Tense' }
		]);
		expect(changes[1]?.details).toEqual([
			{ label: 'Option added', before: null, after: 'Dropped' }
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

describe('chipWords function', () => {
	const sleep: TProperty = { name: 'Sleep', type: 'select', options: ['GREAT', 'OKAY', 'BAD'] };

	it('should read a chip in Notion’s condition words, listing a few values', () => {
		expect(chipWords({ property: 'Sleep', op: 'is', value: ['GREAT', 'OKAY'] }, sleep)).toEqual({
			operator: 'is',
			value: 'GREAT, OKAY'
		});
		expect(chipWords({ property: 'Rating', op: 'on_or_after', value: 5 }, PROPERTIES[2])).toEqual({
			operator: '≥',
			value: '5'
		});
		expect(
			chipWords({ property: 'Date', op: 'within', value: 'this_week' }, PROPERTIES[1])
		).toEqual({ operator: 'is within', value: 'This week' });
	});

	it('should count three values or more and leave out a value that is missing or not needed', () => {
		const all = { property: 'Sleep', op: 'is_not' as const, value: ['GREAT', 'OKAY', 'BAD'] };
		expect(chipWords(all, sleep)).toEqual({ operator: 'is not', value: '3 options' });
		expect(chipWords({ property: 'Sleep', op: 'is', value: null }, sleep).value).toBeNull();
		expect(chipWords({ property: 'Sleep', op: 'is_empty', value: null }, sleep)).toEqual({
			operator: 'is empty',
			value: null
		});
	});

	it('should read a pill as its value where the condition is “is”, else with the condition first', () => {
		expect(pillText({ property: 'Sleep', op: 'is', value: ['GREAT', 'OKAY'] }, sleep)).toBe(
			'GREAT, OKAY'
		);
		expect(pillText({ property: 'Sleep', op: 'is_not', value: 'BAD' }, sleep)).toBe('Is not BAD');
		expect(pillText({ property: 'Rating', op: 'on_or_after', value: 5 }, PROPERTIES[2])).toBe(
			'≥ 5'
		);
		expect(pillText({ property: 'Date', op: 'within', value: 'this_week' }, PROPERTIES[1])).toBe(
			'This week'
		);
		expect(pillText({ property: 'Sleep', op: 'is_empty', value: null }, sleep)).toBe('Is empty');
		expect(pillText({ property: 'Sleep', op: 'is', value: null }, sleep)).toBeNull();
	});
});
