import { diffLines } from 'diff';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { withViews, type TProperty, type TView } from './database';
import {
	withOptions,
	withPropertyAdded,
	withPropertyRemoved,
	withPropertyRenamed
} from './schema-edit';
import { withRepeat } from './templates/template-settings';

// A database.yaml as the Notion importer writes it, with a one-line `columns:` list
const FILE = `$kioku: database@1
icon: "🎴"
properties:
  - name: "*Date"
    type: date
  - name: "*Sleep Quality"
    type: select
    options:
      - { name: GREAT, color: green }
      - { name: BAD, color: red }
  - name: Mood
    type: select
    options: [Calm, Tense]
  - name: Startup Note
    type: text

views:
  - name: "🛠 Management"
    type: table
    sort:
      - property: "*Date"
        order: descending
    columns: ["*Date", "*Sleep Quality", Mood, Startup Note]

templates:
  default: "@Today"
`;

const PROPERTIES: TProperty[] = [
	{ name: '*Date', type: 'date' },
	{ name: '*Sleep Quality', type: 'select', options: ['GREAT', 'BAD'] },
	{ name: 'Mood', type: 'select', options: ['Calm', 'Tense'] },
	{ name: 'Startup Note', type: 'text' }
];

// The view as Rust reads it from FILE
const MANAGEMENT: TView = {
	name: '🛠 Management',
	type: 'table',
	filters: [],
	sorts: [{ property: '*Date', descending: true }],
	columns: ['*Date', '*Sleep Quality', 'Mood', 'Startup Note']
};

/** The lines an edit removed and added */
function changed(before: string, after: string): { removed: string[]; added: string[] } {
	const parts = diffLines(before, after);
	const of = (kind: 'added' | 'removed'): string[] =>
		parts
			.filter((p) => p[kind] === true)
			.flatMap((p) => p.value.split('\n').filter((l) => l !== ''));
	return { removed: of('removed'), added: of('added') };
}

describe('database.yaml edits', () => {
	it('should write a new filter as its own lines only', () => {
		const filtered: TView = {
			...MANAGEMENT,
			filters: [{ property: '*Sleep Quality', op: 'is', value: 'GREAT' }]
		};

		const { removed, added } = changed(FILE, withViews(FILE, [filtered], PROPERTIES));

		expect(removed).toEqual([]);
		expect(added).toHaveLength(3);
		expect(added.join('\n')).toContain('is: GREAT');
	});

	it('should change only the lines of a changed sort, a renamed view or a hidden column', () => {
		const ascending = withViews(
			FILE,
			[{ ...MANAGEMENT, sorts: [{ property: '*Date', descending: false }] }],
			PROPERTIES
		);
		const renamed = withViews(FILE, [{ ...MANAGEMENT, name: 'This Week' }], PROPERTIES);
		const hidden = withViews(
			FILE,
			[{ ...MANAGEMENT, columns: ['*Date', '*Sleep Quality', 'Mood'] }],
			PROPERTIES
		);

		expect(changed(FILE, ascending)).toEqual({
			removed: ['        order: descending'],
			added: ['        order: ascending']
		});
		expect(changed(FILE, renamed)).toEqual({
			removed: ['  - name: "🛠 Management"'],
			added: ['  - name: "This Week"']
		});
		expect(changed(FILE, hidden).added).toEqual(['    columns: ["*Date", "*Sleep Quality", Mood]']);
	});

	it("should change only the changed view's key, leaving another view written its own way", () => {
		const file = `$kioku: database@1
properties:
  - name: Mood
    type: select
    options: [Calm, Tense]
  - name: Startup Note
    type: text

views:
  - name: Table
    type: table
  - name: Filtered
    filter:
      - any:
          - property: Mood
            is: Calm
          - property: Mood
            contains: [Calm, Tense]
      - property: Startup Note
        contains: plan
`;
		// The views as Rust reads them: the filter's groups apart from its conditions
		const table: TView = { name: 'Table', type: 'table', filters: [], sorts: [] };
		const filtered: TView = {
			name: 'Filtered',
			filters: [{ property: 'Startup Note', op: 'contains', value: 'plan' }],
			groups: [
				{
					any: [
						{ property: 'Mood', op: 'is', value: 'Calm' },
						{ property: 'Mood', op: 'contains', value: ['Calm', 'Tense'] }
					]
				}
			],
			sorts: []
		};

		const next = withViews(file, [{ ...table, open: 'center_peek' }, filtered], PROPERTIES, [
			table,
			filtered
		]);

		expect(changed(file, next)).toEqual({ removed: [], added: ['    open: center_peek'] });
	});

	it('should add and remove a view as its own lines', () => {
		const board: TView = {
			name: 'By mood',
			type: 'board',
			filters: [],
			sorts: [],
			groupBy: { property: 'Mood', hideEmpty: false }
		};

		const withBoard = withViews(FILE, [MANAGEMENT, board], PROPERTIES);

		expect(changed(FILE, withBoard)).toEqual({
			removed: [],
			added: ['  - name: By mood', '    type: board', '    group_by:', '      property: Mood']
		});
		expect(withViews(withBoard, [MANAGEMENT], PROPERTIES)).toBe(FILE);
	});

	it('should add, rename and remove a property as its own lines', () => {
		expect(changed(FILE, withPropertyAdded(FILE, 'Energy', 'number'))).toEqual({
			removed: [],
			added: ['  - name: Energy', '    type: number']
		});
		// A rename changes the property and the view's column naming it
		expect(changed(FILE, withPropertyRenamed(FILE, 'Startup Note', 'Note')).removed).toHaveLength(
			2
		);
		expect(changed(FILE, withPropertyRemoved(FILE, 'Startup Note')).removed).toEqual([
			'  - name: Startup Note',
			'    type: text',
			'    columns: ["*Date", "*Sleep Quality", Mood, Startup Note]'
		]);
	});

	it('should add an option as one line, in the form the options are written in', () => {
		const colored = withOptions(FILE, '*Sleep Quality', [
			{ name: 'GREAT', color: 'green' },
			{ name: 'OKAY', color: 'yellow' },
			{ name: 'BAD', color: 'red' }
		]);
		const plain = withOptions(FILE, 'Mood', [
			{ name: 'Calm' },
			{ name: 'Tense' },
			{ name: 'Tired' }
		]);

		expect(changed(FILE, colored)).toEqual({
			removed: [],
			added: ['      - { name: OKAY, color: yellow }']
		});
		expect(changed(FILE, plain)).toEqual({
			removed: ['    options: [Calm, Tense]'],
			added: ['    options: [Calm, Tense, Tired]']
		});
	});

	it('should add a repeat as its own lines and keep template variables as written', () => {
		const next = withRepeat(FILE, 'Week', {
			template: 'Week',
			every: 'week',
			weekdays: ['monday'],
			title: '{{start:DD.MM}} - {{end:DD.MM}}'
		});

		expect(changed(FILE, next).removed).toEqual([]);
		expect(next).toContain('{{start:DD.MM}} - {{end:DD.MM}}');
	});

	it('should keep lines written in another style as they are', () => {
		const hand = `properties:
- name: Status
  type: select
  options:   [Todo,   Done]   # the two we use
views:
-   name: All
    sort:
    -   property: Status
        order: ascending
`;
		const view: TView = {
			name: 'All',
			filters: [{ property: 'Status', op: 'is', value: 'Done' }],
			sorts: [{ property: 'Status', descending: false }]
		};
		const status: TProperty[] = [{ name: 'Status', type: 'select', options: ['Todo', 'Done'] }];

		const next = withViews(hand, [view], status);

		expect(changed(hand, next).removed).toEqual([]);
		expect(changed(hand, next).added).toHaveLength(3);
		expect((parse(next) as { views: unknown[] }).views).toEqual([
			{
				name: 'All',
				filter: [{ property: 'Status', is: 'Done' }],
				sort: [{ property: 'Status', order: 'ascending' }]
			}
		]);
		expect(withViews(hand, [{ ...view, filters: [] }], status)).toBe(hand);
	});
});
