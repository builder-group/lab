import { describe, expect, it } from 'vitest';
import {
	DEFAULT_VIEW,
	localDate,
	newRowProperties,
	parseInput,
	parseSchema,
	relativeDay,
	toRowQuery,
	withViews,
	type TView
} from './database';
import { formatValue } from './format';

const SCHEMA = `# Columns of the reading list
properties:
  - name: Status
    type: select
    options: [To read, Reading, Done]
  - name: Rating
    type: number
  - name: Finished
    type: date

views:
  - name: Finished
    filter:
      - property: Status
        is: Done
      - property: Finished
        after: 2026-01-01
      - property: Rating
        is_empty: false
    sort:
      - property: Rating
        order: descending

# Added by hand
icon: book
`;

const LIFEOS = `properties:
  - name: Status
    type: status
    options:
      - { name: Inbox, group: todo }
      - { name: Active, group: doing }
      - { name: Done, group: done }
  - name: Pillar
    type: relation
    database: Pillars
    reverse: Notes
  - name: Progress
    type: formula
    formula: prop("Completed") / prop("Goal")
    format: percent

views:
  - name: Inbox
    type: list
    filter:
      - any:
          - property: Status
            is_empty: true
          - property: Name
            contains: "<<"
          - all:
              - property: Pillar
                contains: this
    group_by:
      property: Status
      hide_empty: true
    columns: [Status, Pillar]
`;

describe('databases', () => {
	it('reads property types and falls back to text', () => {
		const schema = parseSchema(
			'properties:\n  - name: Status\n    type: select\n    options: [A, B]\n  - name: Note\n    type: weird\n'
		);
		expect(schema.properties).toEqual([
			{ name: 'Status', type: 'select', options: ['A', 'B'] },
			{ name: 'Note', type: 'text', options: undefined }
		]);
		expect(schema.views).toEqual([DEFAULT_VIEW]);
	});

	it('reads views written like sentences', () => {
		expect(parseSchema(SCHEMA).views).toEqual([
			{
				name: 'Finished',
				filters: [
					{ property: 'Status', op: 'is', value: 'Done' },
					{ property: 'Finished', op: 'above', value: '2026-01-01' },
					{ property: 'Rating', op: 'is_not_empty', value: null }
				],
				sorts: [{ property: 'Rating', descending: true }]
			}
		]);
		expect(parseSchema('properties: [\n').views).toEqual([DEFAULT_VIEW]);
	});

	it('writes views back without touching the rest of the file', () => {
		const schema = parseSchema(SCHEMA);
		const views: TView[] = [
			...schema.views,
			{ name: 'Reading', filters: [{ property: 'Status', op: 'is', value: 'Reading' }], sorts: [] }
		];
		const next = withViews(SCHEMA, views, schema.properties);
		expect(next.startsWith(SCHEMA.slice(0, SCHEMA.indexOf('views:')))).toBe(true);
		expect(next.endsWith('\n# Added by hand\nicon: book\n')).toBe(true);
		expect(parseSchema(next).views).toEqual(views);
		// Dates keep their words, so the file reads naturally
		expect(next).toContain('after: 2026-01-01');

		const added = withViews('properties: []\n', [DEFAULT_VIEW], []);
		expect(added).toBe('properties: []\n\nviews:\n  - name: All\n');
	});

	it('rewrites views written in any YAML style without losing items', () => {
		const flat =
			'properties: []\nviews:\n- name: Old\n# a note about the next view\n- name: Other\nicon: book\n';
		const next = withViews(flat, [DEFAULT_VIEW], []);
		expect(parseSchema(next).views).toEqual([DEFAULT_VIEW]);
		expect(next).toContain('icon: book');
		const quoted = withViews('"views": []\n', [DEFAULT_VIEW], []);
		expect(quoted.match(/views/g)).toHaveLength(1);
		expect(() => withViews('properties: [\n', [DEFAULT_VIEW], [])).toThrow();
	});

	it('turns a view into a query the index understands', () => {
		const schema = parseSchema(SCHEMA);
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
		expect(toRowQuery('Books', schema, view, 100)).toEqual({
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

	it('passes nested groups, grouping and the showing page to the index', () => {
		const schema = parseSchema(LIFEOS);
		const view = schema.views[0] ?? DEFAULT_VIEW;
		const query = toRowQuery('Notes', schema, view, 50, 'LifeOS.md');
		expect(query.filters).toEqual([
			{
				any: [
					{ property: 'Status', op: 'is_empty', value: null },
					{ property: null, op: 'contains', value: '<<' },
					{ all: [{ property: 'Pillar', op: 'contains', value: 'this' }] }
				]
			}
		]);
		expect(query.groupBy).toEqual({ property: 'Status', hideEmpty: true });
		expect(query.this).toBe('LifeOS.md');
	});

	it('gives a new row the values its view filters for', () => {
		const schema = parseSchema(SCHEMA);
		expect(newRowProperties(schema, schema.views[0] ?? DEFAULT_VIEW)).toEqual({ Status: 'Done' });
	});

	it('reads relative days and on-or-after filters and writes them back as written', () => {
		const text = `properties:
  - name: Date
    type: date
views:
  - name: Upcoming
    filter:
      - property: Date
        on_or_after: today
      - property: Date
        before: tomorrow
    group_by: Date
`;
		const schema = parseSchema(text);
		const [view] = schema.views;
		expect(view?.filters).toEqual([
			{ property: 'Date', op: 'on_or_after', value: 'today' },
			{ property: 'Date', op: 'below', value: 'tomorrow' }
		]);
		expect(view?.groupBy).toEqual({ property: 'Date', hideEmpty: false });
		const written = withViews(text, schema.views, schema.properties);
		expect(written).toContain('on_or_after: today');
		expect(written).toContain('before: tomorrow');
		expect(parseSchema(written).views).toEqual(schema.views);
	});

	it('gives a new row the day a relative date filter asks for', () => {
		const schema = parseSchema('properties:\n  - name: Date\n    type: date\n');
		const view: TView = {
			name: 'Today',
			filters: [{ property: 'Date', op: 'is', value: 'today' }],
			sorts: []
		};
		const now = new Date();
		expect(newRowProperties(schema, view)).toEqual({ Date: localDate(now) });
		expect(relativeDay('yesterday', new Date(2026, 2, 1))).toBe('2026-02-28');
		expect(relativeDay('2026-02-28', now)).toBeNull();
	});

	it('stores numbers as numbers and empty input as nothing', () => {
		expect(parseInput('number', ' 4 ')).toBe(4);
		expect(parseInput('text', '  ')).toBeNull();
		expect(parseInput('multi_select', 'Health, Joy,')).toEqual(['Health', 'Joy']);
	});

	it('reads relations, rollups, formulas and status groups', () => {
		const [status, pillar, progress] = parseSchema(LIFEOS).properties;
		expect(status).toEqual({
			name: 'Status',
			type: 'status',
			options: ['Inbox', 'Active', 'Done'],
			groups: { Inbox: 'todo', Active: 'doing', Done: 'done' }
		});
		expect(pillar).toEqual({
			name: 'Pillar',
			type: 'relation',
			database: 'Pillars',
			reverse: 'Notes'
		});
		expect(progress).toMatchObject({ type: 'formula', format: 'percent' });
	});

	it('keeps view type, groups, grouping and columns when views are saved', () => {
		const schema = parseSchema(LIFEOS);
		const next = withViews(LIFEOS, schema.views, schema.properties);
		expect(parseSchema(next).views).toEqual(schema.views);
		expect(schema.views[0]).toMatchObject({ type: 'list', columns: ['Status', 'Pillar'] });
	});

	it('shows computed values as text', () => {
		const progress = parseSchema(LIFEOS).properties[2];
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
});
