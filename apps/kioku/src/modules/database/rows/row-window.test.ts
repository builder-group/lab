import { describe, expect, it } from 'vitest';
import type { RowPage } from '@/environment';
import { groupKey } from './GroupHeader';
import {
	groupKeyAt,
	ROW_MARGIN,
	rowAt,
	rowDropAt,
	rowIndex,
	rowItems,
	rowWindow,
	withEdits,
	withHeld,
	withLanded,
	withMoved,
	type THeldInPage
} from './row-window';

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

	it('should nest each group’s sub-groups with their rows and New page, folding a group or a sub-group alone', () => {
		const groups = [
			{
				value: 'Todo',
				title: null,
				count: 3,
				groups: [
					{ value: 'Home', title: null, count: 2 },
					{ value: 'Work', title: null, count: 1 }
				]
			},
			{ value: 'Done', title: null, count: 1, groups: [{ value: 'Home', title: null, count: 1 }] }
		];
		const todo = groupKey('Todo');
		const home = `${todo}/${groupKey('Home')}`;
		const work = `${todo}/${groupKey('Work')}`;
		const doneHome = `${groupKey('Done')}/${groupKey('Home')}`;
		const items = rowItems(groups, 4, new Set([work]));
		expect(items.map((item) => (item.kind === 'row' ? item.index : item.key))).toEqual([
			todo,
			home,
			0,
			1,
			`new:${home}`,
			work,
			groupKey('Done'),
			doneHome,
			3,
			`new:${doneHome}`
		]);
		expect(rowItems(groups, 4, new Set([todo])).map((item) => item.kind)).toEqual([
			'group',
			'group',
			'group',
			'row',
			'new'
		]);
		// A drop under a group's header lands in its first sub-group, and a row's group is its sub-group
		expect(rowDropAt(items, groups, 4, 1)).toMatchObject({ key: home, start: 0, end: 2 });
		expect(rowDropAt(items, groups, 4, 9)).toMatchObject({ key: doneHome, start: 3, before: 4 });
		expect(groupKeyAt(groups, 2)).toBe(work);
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

describe('rowDropAt function', () => {
	const groups = [
		{ value: 'Todo', title: null, count: 2 },
		{ value: 'Done', title: null, count: 3 }
	];
	// Todo, 0, 1, New, Done, 2, 3, 4, New
	const items = rowItems(groups, 5, new Set());

	it('should place a drop before the row below it, without groups', () => {
		const flat = rowItems(null, 3, new Set());
		expect(rowDropAt(flat, null, 3, 0)).toMatchObject({ key: null, start: 0, end: 3, before: 0 });
		expect(rowDropAt(flat, null, 3, 3)).toMatchObject({ before: 3 });
	});

	it('should place a drop in the group whose rows it is between, at its top under the header and at its end above New', () => {
		expect(rowDropAt(items, groups, 5, 1)).toMatchObject({ key: groupKey('Todo'), before: 0 });
		expect(rowDropAt(items, groups, 5, 3)).toMatchObject({ key: groupKey('Todo'), before: 2 });
		expect(rowDropAt(items, groups, 5, 5)).toMatchObject({
			key: groupKey('Done'),
			start: 2,
			end: 5,
			before: 2
		});
		expect(rowDropAt(items, groups, 5, 9)).toMatchObject({ key: groupKey('Done'), before: 5 });
	});

	it('should take a drop between a group’s New and the next header as the group’s end, and none above the first', () => {
		expect(rowDropAt(items, groups, 5, 4)).toMatchObject({ key: groupKey('Todo'), before: 2 });
		expect(rowDropAt(items, groups, 5, 0)).toBeNull();
	});

	it('should name the group of a row by its index', () => {
		expect(groupKeyAt(groups, 1)).toBe(groupKey('Todo'));
		expect(groupKeyAt(groups, 2)).toBe(groupKey('Done'));
		expect(groupKeyAt(null, 2)).toBeNull();
	});
});

describe('withMoved function', () => {
	const titles = (moved: RowPage | null): string[] | undefined =>
		moved?.rows.map((row) => row.title);

	it('should put the rows moved before the row at the place, in their order', () => {
		const at = page(10, ['A', 'B', 'C', 'D', 'E']);
		expect(titles(withMoved(at, ['Books/E.md'], 11))).toEqual(['A', 'E', 'B', 'C', 'D']);
		expect(titles(withMoved(at, ['Books/A.md', 'Books/C.md'], 14))).toEqual([
			'B',
			'D',
			'A',
			'C',
			'E'
		]);
		expect(titles(withMoved(at, ['Books/B.md'], 15))).toEqual(['A', 'C', 'D', 'E', 'B']);
	});

	it('should leave it to Rust where the page holds neither the rows nor the place', () => {
		const at = page(10, ['A', 'B', 'C']);
		expect(withMoved(at, ['Books/Z.md'], 11)).toBeNull();
		expect(withMoved(at, ['Books/A.md'], 20)).toBeNull();
	});
});

describe('withLanded function', () => {
	const grouped = (counts: [string, number][]): RowPage => ({
		...page(0, ['A', 'B', 'C', 'D']),
		groups: counts.map(([value, count]) => ({ value, title: null, count }))
	});
	const target = (rows: RowPage, line: number) => {
		const at = rowDropAt(rowItems(rows.groups, 4, new Set()), rows.groups, 4, line);
		if (at == null) {
			throw new Error('No place to drop');
		}
		return at;
	};

	it('should put a row dropped into another group there, with its value, and count it in its new group', () => {
		// Todo: A, B; Done: C, D. A drops between C and D.
		const rows = grouped([
			['Todo', 2],
			['Done', 2]
		]);
		const values = new Map([['Books/A.md', { Status: 'Done' }]]);
		const landed = withLanded(rows, ['Books/A.md'], target(rows, 6), values, {
			groups: true,
			subGroups: true
		});
		expect(landed?.rows.map((row) => row.title)).toEqual(['B', 'C', 'A', 'D']);
		expect(landed?.rows[2]?.properties).toEqual({ Rating: 1, Status: 'Done' });
		expect(landed?.groups?.map((group) => group.count)).toEqual([1, 3]);
	});

	it('should leave out a group the drop empties where the view hides empty groups, and keep it where it shows them', () => {
		const rows = grouped([
			['Todo', 1],
			['Done', 3]
		]);
		const into = target(rows, 5);
		const hiding = withLanded(rows, ['Books/A.md'], into, new Map(), {
			groups: true,
			subGroups: true
		});
		expect(hiding?.groups?.map((group) => group.value)).toEqual(['Done']);
		const showing = withLanded(rows, ['Books/A.md'], into, new Map(), {
			groups: false,
			subGroups: false
		});
		expect(showing?.groups?.map((group) => group.count)).toEqual([0, 4]);
	});
});

describe('withHeld function', () => {
	function held(title: string, overrides: Partial<THeldInPage> = {}): THeldInPage {
		const path = `Books/${title}.md`;
		return {
			row: { path, title, properties: { Status: 'Done' } },
			isAt: (at) => at === path,
			group: null,
			below: null,
			isKept: false,
			groupBy: null,
			subGroupBy: null,
			...overrides
		};
	}

	function whole(titles: string[], groups: RowPage['groups'] = null): RowPage {
		const { length } = titles;
		return { ...page(0, titles), matching: length, total: length, groups };
	}

	const titles = (shown: RowPage): string[] => shown.rows.map((row) => row.title);

	it('should show the row once and last, wherever the sort has it', () => {
		const shown = withHeld(whole(['New', 'A', 'B']), held('New'), 3);

		expect(titles(shown.page)).toEqual(['A', 'B', 'New']);
		expect([shown.page.matching, shown.count]).toEqual([3, 3]);
	});

	it('should show a row added below another there, in its group too, and last once that one is gone', () => {
		const groups = ['Todo', 'Done'].map((value) => ({ value, title: null, count: 2 }));
		const below = (path: string, inGroup: boolean): THeldInPage =>
			held('New', { below: path, group: inGroup ? { value: 'Todo', sub: undefined } : null });

		expect(titles(withHeld(whole(['A', 'B']), below('Books/A.md', false), 2).page)).toEqual([
			'A',
			'New',
			'B'
		]);
		expect(
			titles(withHeld(whole(['A', 'B', 'C', 'D'], groups), below('Books/A.md', true), 4).page)
		).toEqual(['A', 'New', 'B', 'C', 'D']);
		expect(titles(withHeld(whole(['A', 'B']), below('Books/Gone.md', false), 2).page)).toEqual([
			'A',
			'B',
			'New'
		]);
	});

	it('should keep an edited row where the rows have it, and put one its new value took from them back there', () => {
		const kept = (below: string | null): THeldInPage => held('Edited', { below, isKept: true });

		const listed = withHeld(whole(['Edited', 'A', 'B']), kept('Books/B.md'), 3);
		expect(titles(listed.page)).toEqual(['Edited', 'A', 'B']);
		const left = withHeld(whole(['A', 'B']), kept('Books/A.md'), 2);
		expect(titles(left.page)).toEqual(['A', 'Edited', 'B']);
		expect([left.page.matching, left.count]).toEqual([3, 3]);
		expect(titles(withHeld(whole(['A', 'B']), kept(null), 2).page)).toEqual(['Edited', 'A', 'B']);
	});

	it('should show a row the filters leave out, so the view isn’t empty', () => {
		const shown = withHeld({ ...whole([]), total: 2 }, held('New'), 0);

		expect(titles(shown.page)).toEqual(['New']);
		expect([shown.page.matching, shown.page.total, shown.count]).toEqual([1, 2, 1]);
	});

	it('should show the row after those before Load more', () => {
		const shown = withHeld({ ...page(0, ['A', 'B']), matching: 5 }, held('New'), 2);

		expect(titles(shown.page)).toEqual(['A', 'B', 'New']);
		expect([shown.page.matching, shown.count]).toEqual([6, 3]);
	});

	it('should leave the line to a row of a window that doesn’t reach the end', () => {
		const shown = withHeld(page(300, ['A', 'B']), held('New'), 1000);

		expect(titles(shown.page)).toEqual(['A', 'B']);
		expect(shown.count).toBe(1001);
	});

	it('should keep the row at the end of the group it was added in, whatever its value now', () => {
		const groups = [
			{ value: 'To do', title: null, count: 1 },
			{ value: 'Done', title: null, count: 2 }
		];
		const added = held('New', { group: { value: 'To do', sub: undefined }, groupBy: 'Status' });
		const shown = withHeld(whole(['A', 'New', 'B'], groups), added, 3);

		expect(titles(shown.page)).toEqual(['A', 'New', 'B']);
		expect(shown.page.groups?.map((group) => group.count)).toEqual([2, 1]);
	});

	it('should put a row added in no group in its value’s, also one the view has none of', () => {
		const shown = withHeld(
			whole(['A'], [{ value: 'To do', title: null, count: 1 }]),
			held('New', { groupBy: 'Status' }),
			1
		);

		expect(titles(shown.page)).toEqual(['A', 'New']);
		expect(shown.page.groups?.map((group) => [group.value, group.count])).toEqual([
			['To do', 1],
			['Done', 1]
		]);
	});

	it('should keep the row at the end of its sub-group', () => {
		const groups = [
			{
				value: 'Done',
				title: null,
				count: 2,
				groups: [
					{ value: 'Home', title: null, count: 1 },
					{ value: 'Work', title: null, count: 1 }
				]
			}
		];
		const added = held('New', { group: { value: 'Done', sub: 'Home' }, groupBy: 'Status' });

		expect(titles(withHeld(whole(['A', 'B'], groups), added, 2).page)).toEqual(['A', 'New', 'B']);
	});
});
