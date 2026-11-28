import { describe, expect, it } from 'vitest';
import { parseSchema, withViews } from './database';
import {
	withDatabaseKey,
	withKeyRenamed,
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
`;

describe('schema edits', () => {
	it('should add a property and keep comments and the hand-written style', () => {
		const next = withPropertyAdded(SCHEMA, 'Priority', 'status');
		expect(next.startsWith('# The areas of life everything else serves\n')).toBe(true);
		expect(next).toContain('options: [Personal, Professional]');
		expect(next).toContain('      - { name: Paused, group: todo }');
		expect(parseSchema(next).properties.at(-1)).toEqual({
			name: 'Priority',
			type: 'status',
			options: ['Not started', 'In progress', 'Done'],
			groups: { 'Not started': 'todo', 'In progress': 'doing', 'Done': 'done' }
		});
		const relation = withPropertyAdded('properties: []\n', 'Pillar', 'relation', {
			database: 'Pillars'
		});
		expect(parseSchema(relation).properties).toEqual([
			{ name: 'Pillar', type: 'relation', database: 'Pillars' }
		]);
	});

	it('should rename a property everywhere this file names it', () => {
		const next = withPropertyRenamed(SCHEMA, 'Category', 'Area');
		const schema = parseSchema(next);
		expect(schema.properties[0]?.name).toBe('Area');
		expect(schema.views[0]).toMatchObject({
			sorts: [{ property: 'Area', descending: false }],
			groupBy: { property: 'Area', hideEmpty: false },
			columns: ['Area', 'Status']
		});
		expect(next).toContain('          - property: Area\n            is: Personal');
		expect(withPropertyRenamed(SCHEMA, 'Outcomes', 'Goals')).toContain(
			'formula: prop("Goals") * 2'
		);
	});

	it('should carry options over when the type changes between option types', () => {
		const status = parseSchema(withPropertyType(SCHEMA, 'Category', 'status'));
		expect(status.properties[0]).toMatchObject({
			type: 'status',
			groups: { Personal: 'todo', Professional: 'todo' }
		});
		const text = parseSchema(withPropertyType(SCHEMA, 'Status', 'text'));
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
		expect(parseSchema(next).properties[1]?.options).toEqual(['Active', 'Paused', 'Retired']);
		expect(withOptions(SCHEMA, 'Category', [{ name: 'Home' }])).toContain('options: [Home]');
	});

	it('should keep option colours, writing coloured select options as maps', () => {
		const next = withOptions(SCHEMA, 'Category', [
			{ name: 'Home', color: 'green' },
			{ name: 'Work' }
		]);
		expect(next).toContain('      - { name: Home, color: green }\n      - { name: Work }');
		const category = parseSchema(next).properties.find((p) => p.name === 'Category');
		expect(category?.options).toEqual(['Home', 'Work']);
		expect(category?.colors).toEqual({ Home: 'green' });
		// A colour Kioku doesn't know falls back to the one picked from the name
		const unknown = parseSchema(withOptions(SCHEMA, 'Category', [{ name: 'A', color: 'teal' }]));
		expect(unknown.properties.find((p) => p.name === 'Category')?.colors).toBeUndefined();
	});

	it('should remove a property and what views say about it', () => {
		const schema = parseSchema(withPropertyRemoved(SCHEMA, 'Category'));
		expect(schema.properties.map((p) => p.name)).toEqual(['Status', 'Outcomes', 'Score']);
		expect(schema.views[0]).toEqual({
			name: 'Active',
			filters: [],
			groups: [{ any: [{ property: 'Status', op: 'in_group', value: 'doing' }] }],
			sorts: [],
			columns: ['Status']
		});
	});

	it('should refuse a file that does not parse', () => {
		expect(() => withPropertyAdded('properties: [\n', 'A', 'text')).toThrow();
	});

	it('should keep status options padded when views are saved', () => {
		const schema = parseSchema(SCHEMA);
		expect(withViews(SCHEMA, schema.views, schema.properties)).toContain(
			'      - { name: Active, group: doing }'
		);
	});

	it('should rename a frontmatter key on its own line only', () => {
		const page = '---\nCategory: Personal\nStatus: Active # keep\n---\nCategory: in the body\n';
		expect(withKeyRenamed(page, 'Category', 'Life area')).toBe(
			'---\nLife area: Personal\nStatus: Active # keep\n---\nCategory: in the body\n'
		);
		expect(withKeyRenamed('---\n"A: b": 1\n---\n', 'A: b', 'C')).toBe('---\nC: 1\n---\n');
		expect(withKeyRenamed('no frontmatter', 'A', 'B')).toBe('no frontmatter');
	});
});

describe('withDatabaseKey', () => {
	it('puts an icon first and keeps the comment and properties', () => {
		const next = withDatabaseKey(SCHEMA, 'icon', '🧭');
		expect(next.split('\n').slice(0, 3)).toEqual([
			'# The areas of life everything else serves',
			'icon: 🧭',
			'properties:'
		]);
		expect(parseSchema(next).properties.map((p) => p.name)).toEqual(
			parseSchema(SCHEMA).properties.map((p) => p.name)
		);
	});

	it('changes and removes it', () => {
		const withIcon = withDatabaseKey(SCHEMA, 'icon', '🧭');
		expect(withDatabaseKey(withIcon, 'icon', '📚')).toContain('icon: 📚');
		expect(withDatabaseKey(withIcon, 'icon', null)).toBe(withDatabaseKey(SCHEMA, 'icon', null));
		expect(withDatabaseKey(withIcon, 'icon', null)).not.toContain('icon:');
	});
});
