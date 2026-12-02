import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, type TView } from '../database';
import { testSchema } from '../test-schema';
import { embedChange, embedView, parseEmbed, parseEmbedTabs, withEmbed } from './embed';

const SCHEMA = testSchema(
	[
		{ name: 'Status', type: 'select', options: ['Open', 'Done'] },
		{ name: 'Week', type: 'relation', database: 'Weekly reviews' }
	],
	[
		{
			name: 'Open',
			filters: [{ property: 'Status', op: 'is', value: 'Open' }],
			sorts: [{ property: 'Name', descending: false }]
		}
	]
);

describe('parseEmbed function', () => {
	it('should read the database, view, layout, filter and sort', () => {
		const spec = parseEmbed(
			'database: Actions\nview: Open\ntype: list\nfilter:\n  - property: Week\n    contains: $this\nsort:\n  - property: Status\n    order: descending'
		);
		expect(spec).toEqual({
			database: 'Actions',
			view: 'Open',
			type: 'list',
			filters: { filters: [{ property: 'Week', op: 'contains', value: '$this' }] },
			sorts: [{ property: 'Status', descending: true }]
		});
	});

	it('should read a board with hidden groups and its dragged order', () => {
		const spec = parseEmbed(
			'database: Projects\ntype: board\ngroup_by:\n  property: Status\n  hidden: [Done, null]\norder: [Kiln, Shed]'
		);
		expect(spec.type).toBe('board');
		expect(spec.groupBy).toEqual({ property: 'Status', hideEmpty: false, hidden: ['Done', null] });
		expect(spec.order).toEqual(['Kiln', 'Shed']);
		expect(embedView(spec, []).order).toEqual(['Kiln', 'Shed']);
	});

	it('should read an empty or broken block as one without a database', () => {
		expect(parseEmbed('').database).toBeNull();
		expect(parseEmbed('database: [unclosed').database).toBeNull();
	});
});

describe('embedView function', () => {
	it('should add the block’s filters to the saved view’s and keep its sort', () => {
		const view = embedView(
			parseEmbed('view: Open\nfilter:\n  - property: Week\n    contains: $this'),
			SCHEMA.views
		);
		expect(view.filters).toEqual([
			{ property: 'Status', op: 'is', value: 'Open' },
			{ property: 'Week', op: 'contains', value: '$this' }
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
				filters: { filters: [{ property: 'Week', op: 'contains', value: '$this' }] },
				sorts: [{ property: 'Status', descending: true }]
			},
			SCHEMA.properties
		);
		expect(next).toBe(
			'database: Actions\nfilter:\n  - property: Week\n    contains: $this\nsort:\n  - property: Status\n    order: descending'
		);
		expect(withEmbed(next, { filters: { filters: [] }, sorts: null }, SCHEMA.properties)).toBe(
			'database: Actions'
		);
	});

	it('should start a block from the picked database', () => {
		expect(withEmbed('', { database: 'Daily Tracking' }, [])).toBe('database: Daily Tracking');
	});

	it('should write grouping and columns, and an empty list of columns', () => {
		const next = withEmbed(
			'database: Actions',
			{ groupBy: { property: 'Status', hideEmpty: true }, columns: ['Status', 'Week'] },
			SCHEMA.properties
		);
		expect(next).toBe(
			'database: Actions\ngroup_by:\n  property: Status\n  hide_empty: true\ncolumns: [Status, Week]'
		);
		expect(withEmbed(next, { groupBy: 'none', columns: [] }, SCHEMA.properties)).toBe(
			'database: Actions\ngroup_by: none\ncolumns: []'
		);
		expect(withEmbed(next, { groupBy: null, columns: null }, SCHEMA.properties)).toBe(
			'database: Actions'
		);
	});

	it('should write a load limit and read it back, ignoring one that isn’t a count of rows', () => {
		const next = withEmbed('database: Actions', { limit: 25 }, []);
		expect(next).toBe('database: Actions\nlimit: 25');
		expect(parseEmbed(next).limit).toBe(25);
		expect(withEmbed(next, { limit: null }, [])).toBe('database: Actions');
		expect(parseEmbed('database: Actions\nlimit: lots').limit).toBeUndefined();
	});

	it('should keep column widths dragged in the block over the saved view’s, in whole px', () => {
		const saved: TView = { ...DEFAULT_VIEW, name: 'Table', widths: { Name: 240, Status: 120 } };
		const current = embedView(parseEmbed('database: Actions\nview: Table'), [saved]);
		const change = embedChange(
			current,
			{ ...current, widths: { ...current.widths, Status: 180 } },
			saved
		);
		expect(change).toEqual({ widths: { Status: 180 } });
		const next = withEmbed('database: Actions\nview: Table', change, []);
		expect(next).toBe('database: Actions\nview: Table\nwidths:\n  Status: 180');
		expect(embedView(parseEmbed(next), [saved]).widths).toEqual({ Name: 240, Status: 180 });
		expect(parseEmbed('widths:\n  Name: wide\n  Status: 99.5').widths).toBeUndefined();
	});
});

describe('embedded grouping and columns', () => {
	const GROUPED = testSchema(
		[{ name: 'Status', type: 'select', options: ['Open', 'Done'] }],
		[
			{
				name: 'Board',
				filters: [],
				sorts: [],
				groupBy: { property: 'Status', hideEmpty: false },
				columns: ['Status']
			}
		]
	);

	it('should replace the saved view’s grouping and columns, or turn grouping off', () => {
		const spec = parseEmbed(
			'view: Board\ngroup_by:\n  property: Status\n  hide_empty: true\ncolumns: []'
		);
		expect(spec.groupBy).toEqual({ property: 'Status', hideEmpty: true });
		expect(spec.columns).toEqual([]);
		expect(embedView(spec, GROUPED.views)).toMatchObject({
			groupBy: { property: 'Status', hideEmpty: true },
			columns: []
		});
		const off = embedView(parseEmbed('view: Board\ngroup_by: none'), GROUPED.views);
		expect(off.groupBy).toBeUndefined();
		expect(off.columns).toEqual(['Status']);
		expect(embedView(parseEmbed('view: Board'), GROUPED.views).groupBy).toEqual({
			property: 'Status',
			hideEmpty: false
		});
	});

	it('should write only what the editors changed, and drop what matches the saved view', () => {
		const saved = GROUPED.views[0] ?? DEFAULT_VIEW;
		const current = embedView(parseEmbed('view: Board\ncolumns: []'), GROUPED.views);
		expect(embedChange(current, { ...current, groupBy: undefined }, saved)).toEqual({
			groupBy: 'none'
		});
		expect(embedChange(current, { ...current, columns: ['Status'] }, saved)).toEqual({
			columns: null
		});
		expect(
			embedChange(current, { ...current, sorts: [{ property: 'Status', descending: true }] }, saved)
		).toEqual({ sorts: [{ property: 'Status', descending: true }] });
	});
});

describe('embedded tabs', () => {
	const TABS = [
		'database: Actions',
		'tabs:',
		'  - name: Open',
		'    view: Open # the usual',
		'  - type: board',
		'    group_by: Status',
		'  - database: Notes',
		'  - name: Open'
	].join('\n');

	it('should read each tab with the block’s database unless it names its own', () => {
		const tabs = parseEmbedTabs(TABS);
		expect(tabs?.map((t) => [t.name, t.spec.database, t.spec.view, t.spec.type])).toEqual([
			['Open', 'Actions', 'Open', undefined],
			['Actions', 'Actions', null, 'board'],
			['Notes', 'Notes', null, undefined],
			['Open 2', 'Actions', null, undefined]
		]);
		expect(parseEmbedTabs('database: Actions\nview: Open')).toBeNull();
	});

	it('should write a change into its tab only, keeping the others as written', () => {
		const next = withEmbed(
			TABS,
			{ filters: { filters: [{ property: 'Week', op: 'contains', value: '$this' }] } },
			SCHEMA.properties,
			1
		);
		expect(next).toBe(
			TABS.replace(
				'    group_by: Status',
				'    group_by: Status\n    filter:\n      - property: Week\n        contains: $this'
			)
		);
		expect(withEmbed(TABS, { view: null }, SCHEMA.properties, 0)).toBe(
			TABS.replace('    view: Open # the usual\n', '')
		);
	});
});
