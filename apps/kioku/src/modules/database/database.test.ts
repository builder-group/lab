import { describe, expect, it } from 'vitest';
import {
	calculationNamed,
	calculationsFor,
	conditionsFor,
	defaultOp,
	parseInput,
	relativeDay,
	withWrap,
	wraps
} from './database';
import { formatValue } from './properties/format';
import { testSchema } from './test-schema';

// Note: Rust reads and writes database.yaml (`definition.rs`, `edit/` and its tests); these tests cover what the
// window does with a database as Rust sends it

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
						{ property: 'title', op: 'contains', value: '<<' },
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
	it('should read a relative day as the day it means', () => {
		expect(relativeDay('yesterday', new Date(2026, 2, 1))).toBe('2026-02-28');
		expect(relativeDay('one_week_ago', new Date(2026, 11, 2))).toBe('2026-11-25');
		expect(relativeDay('one_month_ago', new Date(2026, 11, 2))).toBe('2026-11-02');
		// A month without the day takes its last, as Rust's reader does
		expect(relativeDay('one_month_ago', new Date(2026, 2, 31))).toBe('2026-02-28');
		expect(relativeDay('one_month_from_now', new Date(2026, 11, 2))).toBe('2027-01-02');
		expect(relativeDay('2026-02-28', new Date())).toBeNull();
	});

	it('should store numbers as numbers and empty input as nothing', () => {
		expect(parseInput('number', ' 4 ')).toBe(4);
		expect(parseInput('text', '  ')).toBeNull();
		expect(parseInput('multi_select', 'Health, Joy,')).toEqual(['Health', 'Joy']);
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
		expect(formatValue({ start: '2026-11-23', end: '2026-11-29' })).toBe('Nov 23 → Nov 29, 2026');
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

describe('withWrap function', () => {
	const all = ['title', 'Status', 'Author'];
	const view = { name: 'All', filters: [], sorts: [] };

	it('should list the other columns when one stops wrapping under Wrap all content, and be it again once all wrap', () => {
		const unwrapped = withWrap({ ...view, wrap: true }, 'Author', false, all);
		expect(unwrapped).toEqual(['title', 'Status']);
		expect(wraps({ ...view, wrap: unwrapped }, 'Status')).toBe(true);
		expect(withWrap({ ...view, wrap: unwrapped }, 'Author', true, all)).toBe(true);
	});

	it('should take wrap out once no column wraps', () => {
		expect(withWrap({ ...view, wrap: ['Author'] }, 'Author', false, all)).toBeNull();
		expect(withWrap(view, 'Status', true, all)).toEqual(['Status']);
	});
});
