import { describe, expect, it } from 'vitest';
import {
	calculationNamed,
	calculationsFor,
	conditionsFor,
	DEFAULT_VIEW,
	defaultOp,
	parseInput,
	relativeDay,
	toRowQuery,
	type TProperty,
	type TView
} from './database';
import { layoutView } from './layouts';
import { formatValue } from './properties/format';
import { testSchema } from './test-schema';

// Note: Rust reads and writes database.yaml (`definition.rs`, `edit/` and its tests); these tests cover what the
// window does with a database as Rust sends it

const PROPERTIES: TProperty[] = [
	{ name: 'Status', type: 'select', options: ['To read', 'Reading', 'Done'] },
	{ name: 'Rating', type: 'number' },
	{ name: 'Finished', type: 'date' }
];

const FINISHED: TView = {
	name: 'Finished',
	filters: [
		{ property: 'Status', op: 'is', value: 'Done' },
		{ property: 'Finished', op: 'above', value: '2026-01-01' },
		{ property: 'Rating', op: 'is_not_empty', value: null }
	],
	sorts: [{ property: 'Rating', descending: true }]
};

const BOOKS = testSchema(PROPERTIES, [FINISHED]);

const NOTES = testSchema(
	[
		{
			name: 'Status',
			type: 'status',
			options: ['Inbox', 'Active', 'Done'],
			groups: { Inbox: 'todo', Active: 'doing', Done: 'done' }
		},
		{ name: 'Pillar', type: 'relation', database: 'Pillars', reverse: 'Notes' },
		{
			name: 'Progress',
			type: 'formula',
			formula: 'prop("Completed") / prop("Goal")',
			format: 'percent'
		}
	],
	[
		{
			name: 'Inbox',
			type: 'list',
			filters: [],
			groups: [
				{
					any: [
						{ property: 'Status', op: 'is_empty', value: null },
						{ property: 'Name', op: 'contains', value: '<<' },
						{ all: [{ property: 'Pillar', op: 'contains', value: '$this' }] }
					]
				}
			],
			sorts: [],
			groupBy: { property: 'Status', hideEmpty: true },
			columns: ['Status', 'Pillar']
		}
	]
);

describe('databases', () => {
	it('should turn a view into a query the index understands', () => {
		const view: TView = {
			name: 'Mixed',
			filters: [
				{ property: 'Rating', op: 'above', value: '3' },
				// No value yet, so it doesn't hide anything
				{ property: 'Status', op: 'is', value: null },
				{ property: 'Gone', op: 'is', value: 'x' },
				{ property: 'Name', op: 'contains', value: 'dune' }
			],
			sorts: [
				{ property: 'Status', descending: false },
				{ property: 'Name', descending: true }
			]
		};
		expect(toRowQuery('Books', BOOKS, view, 100)).toEqual({
			folder: 'Books',
			filters: [
				{ property: 'Rating', op: 'above', value: 3 },
				{ property: null, op: 'contains', value: 'dune' }
			],
			sorts: [
				{ property: 'Status', descending: false },
				{ property: null, descending: true }
			],
			groupBy: null,
			limit: 100,
			this: null,
			today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown
		});
	});

	it('should pass nested groups, grouping and the showing page to the index', () => {
		const view = NOTES.views[0] ?? DEFAULT_VIEW;
		const query = toRowQuery('Notes', NOTES, view, 50, 'life-hub.md');
		expect(query.filters).toEqual([
			{
				any: [
					{ property: 'Status', op: 'is_empty', value: null },
					{ property: null, op: 'contains', value: '<<' },
					{ all: [{ property: 'Pillar', op: 'contains', value: '$this' }] }
				]
			}
		]);
		expect(query.groupBy).toEqual({ property: 'Status', hideEmpty: true });
		expect(query.this).toBe('life-hub.md');
	});

	it('should read a relative day as the day it means', () => {
		expect(relativeDay('yesterday', new Date(2026, 2, 1))).toBe('2026-02-28');
		expect(relativeDay('2026-02-28', new Date())).toBeNull();
	});

	it('should store numbers as numbers and empty input as nothing', () => {
		expect(parseInput('number', ' 4 ')).toBe(4);
		expect(parseInput('text', '  ')).toBeNull();
		expect(parseInput('multi_select', 'Health, Joy,')).toEqual(['Health', 'Joy']);
	});

	it("should send a board's dragged order, which applies until it sorts", () => {
		const board: TView = {
			name: 'Pipeline',
			type: 'board',
			filters: [],
			sorts: [],
			groupBy: { property: 'Status', hideEmpty: false, hidden: ['Done', null] },
			order: ['Piranesi', 'Dune']
		};
		const schema = testSchema([{ name: 'Rating', type: 'number' }]);
		expect(toRowQuery('Books', schema, board, 0).order).toEqual(['Piranesi', 'Dune']);
		const sorted = { ...board, sorts: [{ property: 'Rating', descending: true }] };
		expect(toRowQuery('Books', schema, sorted, 0).order).toBeUndefined();
	});

	it('should group a board by the first status, else the first select', () => {
		const board: TView = { ...DEFAULT_VIEW, type: 'board' };
		const select: TProperty = { name: 'Kind', type: 'select', options: ['A'] };
		const status: TProperty = { name: 'Stage', type: 'status', options: ['Idea'] };
		expect(layoutView(board, [select, status]).groupBy?.property).toBe('Stage');
		expect(layoutView(board, [select]).groupBy?.property).toBe('Kind');
		expect(layoutView(board, []).groupBy).toBeUndefined();
		// A grouping written in the view stays
		const written = { ...board, groupBy: { property: 'Kind', hideEmpty: true } };
		expect(layoutView(written, [select, status])).toBe(written);
	});

	it('should show computed values as text', () => {
		const progress = NOTES.properties[2];
		expect(formatValue(0.756, progress)).toBe('75.6%');
		expect(
			formatValue([
				{ path: 'Pillars/Health.md', title: 'Health' },
				{ path: null, title: 'Wealth' }
			])
		).toBe('Health, Wealth');
		expect(formatValue({ start: '2026-11-23', end: '2026-11-29' })).toBe('23 Nov → 29 Nov 2026');
		expect(formatValue({ error: 'A depends on itself' })).toBe('Error: A depends on itself');
		expect(formatValue(8123.4567)).toBe('8123.46');
	});

	it("should offer the conditions and calculations Rust lists for a type, in the window's words", () => {
		expect(conditionsFor('number').slice(0, 3)).toEqual([
			{ op: 'is', label: '=' },
			{ op: 'is_not', label: '≠' },
			{ op: 'above', label: '>' }
		]);
		expect(conditionsFor('date').find((c) => c.op === 'below')?.label).toBe('Is before');
		expect(conditionsFor('files').map((c) => c.op)).toEqual(['is_empty', 'is_not_empty']);
		expect(defaultOp('files')).toBe('is_not_empty');
		expect(calculationsFor(null).map((c) => c.id)).toEqual([
			'count',
			'count_values',
			'empty',
			'not_empty'
		]);
		expect(calculationsFor('checkbox').at(-1)).toEqual({
			id: 'percent_checked',
			label: 'Percent checked',
			short: 'Checked'
		});
		expect(calculationNamed('constructor')).toBeNull();
	});
});
