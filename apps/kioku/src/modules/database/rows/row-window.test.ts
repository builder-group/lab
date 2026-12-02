import { describe, expect, it } from 'vitest';
import type { RowPage } from '@/environment';
import { groupKey } from './GroupHeader';
import { ROW_MARGIN, rowAt, rowIndex, rowItems, rowWindow, withEdits } from './row-window';

function page(offset: number, titles: string[]): RowPage {
	return {
		matching: 1000,
		offset,
		total: 1000,
		rows: titles.map((title) => ({ path: `Books/${title}.md`, title, properties: { Rating: 1 } })),
		groups: null,
		reverse: [],
		reads: ['Books'],
		readsVersions: false,
		totals: []
	};
}

describe('rowWindow function', () => {
	it('should fetch from the first row while the top is in view', () => {
		expect(rowWindow(null, 0, 30)).toEqual({ offset: 0, limit: 30 + ROW_MARGIN });
	});

	it('should reach the margin beyond the rows in view', () => {
		expect(rowWindow(null, 300, 340)).toEqual({
			offset: 300 - ROW_MARGIN,
			limit: 40 + 2 * ROW_MARGIN
		});
	});

	it('should keep the window until scrolling uses up half the margin', () => {
		const first = rowWindow(null, 300, 340);
		const half = ROW_MARGIN / 2;
		expect(rowWindow(first, 300 + half, 340 + half)).toBe(first);
		expect(rowWindow(first, 300 - half, 340 - half)).toBe(first);
		expect(rowWindow(first, 301 + half, 341 + half)).not.toBe(first);
	});
});

describe('rowItems function', () => {
	it('should list the first rows without groups', () => {
		expect(rowItems(null, 3, new Set())).toEqual([
			{ kind: 'row', index: 0 },
			{ kind: 'row', index: 1 },
			{ kind: 'row', index: 2 }
		]);
	});

	it('should put each group header before its rows and its New page after them, and skip collapsed ones', () => {
		const groups = [
			{ value: 'Todo', title: null, count: 2 },
			{ value: 'Done', title: null, count: 3 },
			{ value: null, title: null, count: 1 }
		];
		const items = rowItems(groups, 6, new Set([groupKey('Done')]));
		expect(items.map((item) => (item.kind === 'row' ? item.index : item.key))).toEqual([
			groupKey('Todo'),
			0,
			1,
			`new:${groupKey('Todo')}`,
			groupKey('Done'),
			groupKey(null),
			5,
			`new:${groupKey(null)}`
		]);
	});

	it('should keep every group header but only the first rows, and a New page only under a whole group, when the view caps them', () => {
		const groups = [
			{ value: 'Todo', title: null, count: 2 },
			{ value: 'Done', title: null, count: 3 }
		];
		const items = rowItems(groups, 3, new Set());
		expect(items.map((item) => (item.kind === 'row' ? item.index : item.key))).toEqual([
			groupKey('Todo'),
			0,
			1,
			`new:${groupKey('Todo')}`,
			groupKey('Done'),
			2
		]);
	});
});

describe('rowAt function', () => {
	it('should find rows by their place among all matching rows', () => {
		const window = page(100, ['A', 'B']);
		expect(rowAt(window, 101)?.title).toBe('B');
		expect(rowAt(window, 99)).toBeUndefined();
		expect(rowIndex(window, 'Books/B.md')).toBe(101);
		expect(rowIndex(window, 'Books/C.md')).toBe(-1);
	});
});

describe('withEdits function', () => {
	it('should lay edits over their rows and keep the other rows as they are', () => {
		const window = page(0, ['A', 'B']);
		const edited = withEdits(window, [{ path: 'Books/A.md', name: 'Rating', value: 5 }]);
		expect(edited.rows[0]?.properties).toEqual({ Rating: 5 });
		expect(edited.rows[1]).toBe(window.rows[1]);
		expect(withEdits(window, [])).toBe(window);
	});
});
