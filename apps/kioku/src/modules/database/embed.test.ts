import { describe, expect, it } from 'vitest';
import { parseSchema } from './database';
import { embedView, parseEmbed, withEmbed } from './embed';

const SCHEMA = parseSchema(`properties:
  - name: Status
    type: select
    options: [Open, Done]
  - name: Week
    type: relation
    database: Weekly reviews

views:
  - name: Open
    filter:
      - property: Status
        is: Open
    sort:
      - property: Name
        order: ascending
`);

describe('parseEmbed function', () => {
	it('should read the database, view, layout, filter and sort', () => {
		const spec = parseEmbed(
			'database: Actions\nview: Open\ntype: list\nfilter:\n  - property: Week\n    contains: this\nsort:\n  - property: Status\n    order: descending'
		);
		expect(spec).toEqual({
			database: 'Actions',
			view: 'Open',
			type: 'list',
			filters: { filters: [{ property: 'Week', op: 'contains', value: 'this' }] },
			sorts: [{ property: 'Status', descending: true }]
		});
	});

	it('should read an empty or broken block as one without a database', () => {
		expect(parseEmbed('').database).toBeNull();
		expect(parseEmbed('database: [unclosed').database).toBeNull();
	});
});

describe('embedView function', () => {
	it('should add the block’s filters to the saved view’s and keep its sort', () => {
		const view = embedView(
			parseEmbed('view: Open\nfilter:\n  - property: Week\n    contains: this'),
			SCHEMA.views
		);
		expect(view.filters).toEqual([
			{ property: 'Status', op: 'is', value: 'Open' },
			{ property: 'Week', op: 'contains', value: 'this' }
		]);
		expect(view.sorts).toEqual([{ property: 'Name', descending: false }]);
	});

	it('should show all rows without a view and replace the sort when the block has one', () => {
		const view = embedView(
			parseEmbed('sort:\n  - property: Status\n    order: descending'),
			SCHEMA.views
		);
		expect(view.name).toBe('All');
		expect(view.filters).toEqual([]);
		expect(view.sorts).toEqual([{ property: 'Status', descending: true }]);
	});
});

describe('withEmbed function', () => {
	it('should change the view and keep other keys and comments as written', () => {
		const source = 'database: Actions # the open ones\nview: Open\ntype: list';
		expect(withEmbed(source, { view: null }, SCHEMA.properties)).toBe(
			'database: Actions # the open ones\ntype: list'
		);
		expect(withEmbed(source, { view: 'Done' }, SCHEMA.properties)).toBe(
			'database: Actions # the open ones\nview: Done\ntype: list'
		);
	});

	it('should write filters and sorts in database.yaml’s style', () => {
		const next = withEmbed(
			'database: Actions',
			{
				filters: { filters: [{ property: 'Week', op: 'contains', value: 'this' }] },
				sorts: [{ property: 'Status', descending: true }]
			},
			SCHEMA.properties
		);
		expect(next).toBe(
			'database: Actions\nfilter:\n  - property: Week\n    contains: this\nsort:\n  - property: Status\n    order: descending'
		);
		expect(withEmbed(next, { filters: { filters: [] }, sorts: null }, SCHEMA.properties)).toBe(
			'database: Actions'
		);
	});

	it('should start a block from the picked database', () => {
		expect(withEmbed('', { database: 'Daily Tracking' }, [])).toBe('database: Daily Tracking');
	});
});
