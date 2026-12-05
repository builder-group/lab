import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, type TView } from '../database';
import { testSchema } from '../test-schema';
import { blockChange, viewBlockChange } from './view-block';

// Note: Rust composes a block's view with its saved view (`database/view_query.rs` and its tests); these tests cover
// how the block's editors write a change back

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
		const current = saved;
		const change = viewBlockChange(
			current,
			{ ...current, widths: { ...current.widths, Status: 180 } },
			saved
		);
		expect(change).toEqual({ widths: { Status: 180 } });
	});
});

describe('view block grouping and columns', () => {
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

	it('should write only what the editors changed, and drop what matches the saved view', () => {
		const saved = GROUPED.views[0] ?? DEFAULT_VIEW;
		// The block's view as Rust composes it, with no columns of its own
		const current: TView = { ...saved, columns: [] };
		expect(viewBlockChange(current, { ...current, groupBy: undefined }, saved)).toEqual({
			groupBy: 'none'
		});
		expect(viewBlockChange(current, { ...current, columns: ['Status'] }, saved)).toEqual({
			columns: null
		});
		expect(
			viewBlockChange(
				current,
				{ ...current, sorts: [{ property: 'Status', descending: true }] },
				saved
			)
		).toEqual({ sorts: [{ property: 'Status', descending: true }] });
	});
});
