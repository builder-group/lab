import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { withViews, type TView } from './database';
import {
	withDatabaseKey,
	withOptions,
	withPropertyAdded,
	withPropertyRemoved,
	withPropertyRenamed,
	withPropertyType
} from './schema-edit';

const SCHEMA = `# The areas of life everything else serves
properties:
  - name: Category
    type: select
    options: [Personal, Professional]
  - name: Status
    type: status
    options:
      - { name: Paused, group: todo }
      - { name: Active, group: doing }
  - name: Outcomes
    type: rollup
    relation: Goal Outcomes
    property: Name
    function: count
  - name: Score
    type: formula
    formula: prop("Outcomes") * 2

views:
  - name: Active
    filter:
      - any:
          - property: Category
            is: Personal
          - property: Status
            in_group: doing
    sort:
      - property: Category
        order: ascending
    group_by:
      property: Category
    columns: [Category, Status]
    wrap: [Category]
    widths:
      Category: 180
`;

// Note: Rust reads what these edits write (`definition.rs`); the e2e tests check it accepts the app's edits

interface TWritten {
	properties: Record<string, unknown>[];
	views?: Record<string, unknown>[];
}

/** The file as plain YAML */
function written(text: string): TWritten {
	return parse(text, { schema: 'core' }) as TWritten;
}

function names(text: string): unknown[] {
	return written(text).properties.map((p) => p['name']);
}

describe('schema edits', () => {
	it('should add a property and keep comments and the hand-written style', () => {
		const next = withPropertyAdded(SCHEMA, 'Priority', 'status');
		expect(next.startsWith('# The areas of life everything else serves\n')).toBe(true);
		expect(next).toContain('options: [Personal, Professional]');
		expect(next).toContain('      - { name: Paused, group: todo }');
		expect(written(next).properties.at(-1)).toEqual({
			name: 'Priority',
			type: 'status',
			options: [
				{ name: 'Not started', group: 'todo' },
				{ name: 'In progress', group: 'doing' },
				{ name: 'Done', group: 'done' }
			]
		});
		const relation = withPropertyAdded('properties: []\n', 'Pillar', 'relation', {
			database: 'Pillars'
		});
		expect(written(relation).properties).toEqual([
			{ name: 'Pillar', type: 'relation', database: 'Pillars' }
		]);
	});

	it('should rename a property everywhere this file names it', () => {
		const next = withPropertyRenamed(SCHEMA, 'Category', 'Area');
		expect(names(next)[0]).toBe('Area');
		expect(written(next).views?.[0]).toMatchObject({
			sort: [{ property: 'Area', order: 'ascending' }],
			group_by: { property: 'Area' },
			columns: ['Area', 'Status'],
			wrap: ['Area'],
			widths: { Area: 180 }
		});
		expect(next).toContain('          - property: Area\n            is: Personal');
		expect(withPropertyRenamed(SCHEMA, 'Outcomes', 'Goals')).toContain(
			'formula: prop("Goals") * 2'
		);
	});

	// `rename_property` writes this output with the rows, and `definition.rs` checks that Rust reads it with no
	// new problem, so a change here updates the fixture and runs that check
	it('should rename a property as the fixture Rust checks', () => {
		const corpus = new URL('../../../src-tauri/src/modules/database/corpus/', import.meta.url);
		const before = fs.readFileSync(new URL('rename-before.yaml', corpus), 'utf8');
		const after = fs.readFileSync(new URL('rename-after.yaml', corpus), 'utf8');
		expect(withPropertyRenamed(before, 'Director', 'Directed by')).toBe(after);
	});

	it('should carry options over when the type changes between option types', () => {
		const status = written(withPropertyType(SCHEMA, 'Category', 'status'));
		expect(status.properties[0]).toMatchObject({
			type: 'status',
			options: [
				{ name: 'Personal', group: 'todo' },
				{ name: 'Professional', group: 'todo' }
			]
		});
		const text = written(withPropertyType(SCHEMA, 'Status', 'text'));
		expect(text.properties[1]).toEqual({ name: 'Status', type: 'text' });
		const rollup = withPropertyType(SCHEMA, 'Outcomes', 'number');
		expect(rollup).not.toContain('function: count');
	});

	it('should write options in order with their status groups', () => {
		const next = withOptions(SCHEMA, 'Status', [
			{ name: 'Active', group: 'doing' },
			{ name: 'Paused', group: 'todo' },
			{ name: 'Retired', group: 'done' }
		]);
		expect(next).toContain('      - { name: Retired, group: done }');
		expect(written(next).properties[1]?.['options']).toEqual([
			{ name: 'Active', group: 'doing' },
			{ name: 'Paused', group: 'todo' },
			{ name: 'Retired', group: 'done' }
		]);
		expect(withOptions(SCHEMA, 'Category', [{ name: 'Home' }])).toContain('options: [Home]');
	});

	it('should keep option colours, writing coloured select options as maps', () => {
		const next = withOptions(SCHEMA, 'Category', [
			{ name: 'Home', color: 'green' },
			{ name: 'Work' }
		]);
		expect(next).toContain('      - { name: Home, color: green }\n      - { name: Work }');
		expect(written(next).properties[0]?.['options']).toEqual([
			{ name: 'Home', color: 'green' },
			{ name: 'Work' }
		]);
	});

	it('should remove a property and what views say about it', () => {
		const next = withPropertyRemoved(SCHEMA, 'Category');
		expect(names(next)).toEqual(['Status', 'Outcomes', 'Score']);
		expect(written(next).views?.[0]).toEqual({
			name: 'Active',
			filter: [{ any: [{ property: 'Status', in_group: 'doing' }] }],
			columns: ['Status']
		});
	});

	it('should refuse a file that does not parse', () => {
		expect(() => withPropertyAdded('properties: [\n', 'A', 'text')).toThrow();
	});

	it('should keep status options padded when views are saved', () => {
		const views: TView[] = [{ name: 'Active', filters: [], sorts: [] }];
		expect(withViews(SCHEMA, views, [])).toContain('      - { name: Active, group: doing }');
	});
});

describe('withDatabaseKey', () => {
	it('should put an icon first and keep the comment and properties', () => {
		const next = withDatabaseKey(SCHEMA, 'icon', '🧭');
		expect(next.split('\n').slice(0, 3)).toEqual([
			'# The areas of life everything else serves',
			'icon: 🧭',
			'properties:'
		]);
		expect(names(next)).toEqual(names(SCHEMA));
	});

	it('should change a key and remove it', () => {
		const withIcon = withDatabaseKey(SCHEMA, 'icon', '🧭');
		expect(withDatabaseKey(withIcon, 'icon', '📚')).toContain('icon: 📚');
		expect(withDatabaseKey(withIcon, 'icon', null)).toBe(withDatabaseKey(SCHEMA, 'icon', null));
		expect(withDatabaseKey(withIcon, 'icon', null)).not.toContain('icon:');
	});
});
