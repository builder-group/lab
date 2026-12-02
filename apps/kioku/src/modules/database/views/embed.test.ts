import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, type TView } from '../database';
import { testSchema } from '../test-schema';
import { blockChange, embedChange, embedView, type TEmbedSpec } from './embed';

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

// A block's view as Rust reads it (`read_view_blocks`), with what a test sets
function spec(own: Partial<TEmbedSpec>): TEmbedSpec {
	return { database: 'Actions', view: null, filters: [], isUngrouped: false, ...own };
}

describe('embedView function', () => {
	it('should add the block’s filters to the saved view’s and keep its sort', () => {
		const view = embedView(
			spec({ view: 'Open', filters: [{ property: 'Week', op: 'contains', value: '$this' }] }),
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
			spec({ sorts: [{ property: 'Status', descending: true }] }),
			SCHEMA.views
		);
		expect(view.name).toBe('All');
		expect(view.filters).toEqual([]);
		expect(view.sorts).toEqual([{ property: 'Status', descending: true }]);
	});

	it('should show a board’s dragged order', () => {
		expect(embedView(spec({ type: 'board', order: ['Kiln', 'Shed'] }), []).order).toEqual([
			'Kiln',
			'Shed'
		]);
	});
});

describe('blockChange function', () => {
	it('should send a change as the block settings Rust writes, a saved view’s sort and grouping by leaving out its own', () => {
		expect(blockChange({ sorts: null, groupBy: 'none', columns: [] })).toEqual({
			isUngrouped: true,
			patch: { sorts: [], columns: [] }
		});
		expect(blockChange({ view: null, limit: 25, groupBy: null })).toEqual({
			view: null,
			limit: 25,
			patch: { groupBy: null }
		});
	});

	it('should keep column widths dragged in the block over the saved view’s', () => {
		const saved: TView = { ...DEFAULT_VIEW, name: 'Table', widths: { Name: 240, Status: 120 } };
		const current = embedView(spec({ view: 'Table' }), [saved]);
		const change = embedChange(
			current,
			{ ...current, widths: { ...current.widths, Status: 180 } },
			saved
		);
		expect(change).toEqual({ widths: { Status: 180 } });
		expect(embedView(spec({ view: 'Table', widths: { Status: 180 } }), [saved]).widths).toEqual({
			Name: 240,
			Status: 180
		});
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
		const own = spec({
			view: 'Board',
			groupBy: { property: 'Status', hideEmpty: true },
			columns: []
		});
		expect(embedView(own, GROUPED.views)).toMatchObject({
			groupBy: { property: 'Status', hideEmpty: true },
			columns: []
		});
		const off = embedView(spec({ view: 'Board', isUngrouped: true }), GROUPED.views);
		expect(off.groupBy).toBeUndefined();
		expect(off.columns).toEqual(['Status']);
		expect(embedView(spec({ view: 'Board' }), GROUPED.views).groupBy).toEqual({
			property: 'Status',
			hideEmpty: false
		});
	});

	it('should write only what the editors changed, and drop what matches the saved view', () => {
		const saved = GROUPED.views[0] ?? DEFAULT_VIEW;
		const current = embedView(spec({ view: 'Board', columns: [] }), GROUPED.views);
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
