import { describe, expect, it, vi } from 'vitest';
import type { Row, RowGroup, RowPage } from '@/environment';
import type { TProperty } from '../../database';
import { rowItems } from '../../rows/row-window';
import type { TNewRowCells } from '../../rows/rows';
import { TableGridCx, type TCellWrite, type TGridKey, type TTableGridInput } from './TableGridCx';

const STATUS: TProperty = { name: 'Status', type: 'status', options: ['Todo', 'Done'] };
const NOTES: TProperty = { name: 'Notes', type: 'text' };
const DONE: TProperty = { name: 'Done', type: 'checkbox' };
const COLUMNS = [STATUS, NOTES, DONE];

function row(name: string, properties: Record<string, unknown> = {}): Row {
	return { path: `Tasks/${name}.md`, title: name, properties };
}

const ROWS = [
	row('A', { Status: 'Todo', Notes: 'one', Done: false }),
	row('B', { Status: 'Done', Notes: 'two', Done: true }),
	row('C', { Status: 'Todo', Notes: '', Done: false })
];

const EMPTY_PAGE: RowPage = {
	matching: 0,
	offset: 0,
	total: 0,
	rows: [],
	groups: null,
	reverse: [],
	reads: [],
	readsVersions: false,
	totals: []
};

/** A grid over `rows`, with every change it asks for recorded */
function gridOver(rows: Row[] = ROWS, overrides: Partial<TTableGridInput> = {}) {
	const page: RowPage = { ...EMPTY_PAGE, matching: rows.length, total: rows.length, rows };
	const writes: TCellWrite[][] = [];
	const renames: [string, string][] = [];
	const added: TNewRowCells[] = [];
	const host = { focus: vi.fn(), focusPaste: vi.fn(), copy: vi.fn(), tellLeftOut: vi.fn() };
	const grid = new TableGridCx();
	grid.mount(host);
	const input: TTableGridInput = {
		page,
		items: rowItems(null, rows.length, new Set()),
		columns: COLUMNS,
		latestPath: (path) => path,
		selected: new Set(),
		isReadOnly: false,
		onSetValue: (target, name, value) => writes.push([[target, name, value]]),
		onSetValues: (cells) => writes.push(cells),
		onPaste: (paste) => {
			writes.push(paste.writes);
			renames.push(
				...paste.renames.map(([target, title]): [string, string] => [target.path, title])
			);
			added.push(...paste.rows);
		},
		onAddRow: vi.fn(),
		onSelectRows: (paths) => {
			input.selected = paths;
			grid.sync(input);
		},
		onTrash: vi.fn(),
		onOpen: vi.fn(),
		...overrides
	};
	grid.sync(input);
	return { grid, input, host, writes, renames, added };
}

function key(name: string, modifiers: Partial<TGridKey> = {}): TGridKey {
	return {
		key: name,
		code: name.length === 1 ? `Key${name.toUpperCase()}` : name,
		shiftKey: false,
		metaKey: false,
		ctrlKey: false,
		altKey: false,
		...modifiers
	};
}

/** Each write as `title.property=value` */
function written(writes: TCellWrite[][]): string[] {
	return writes.flat().map(([target, name, value]) => `${target.title}.${name}=${String(value)}`);
}

describe('TableGridCx class', () => {
	describe('key method', () => {
		it('should put the cursor on the first cell with the first arrow', () => {
			const { grid } = gridOver();

			const isPrevented = grid.key(key('ArrowDown'));

			expect(isPrevented).toBe(true);
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/A.md', column: 0 });
		});

		it('should move between cells and stop at the edges', () => {
			const { grid } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 0 }, false);

			grid.key(key('ArrowUp'));
			grid.key(key('ArrowLeft'));
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/A.md', column: 0 });

			grid.key(key('ArrowDown'));
			grid.key(key('ArrowRight'));
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/B.md', column: 1 });
		});

		it('should go on from where a row stood that left the view', () => {
			const { grid, input } = gridOver();
			grid.select({ path: 'Tasks/B.md', column: 2 }, false);

			const rows = ROWS.filter((each) => each.title !== 'B');
			grid.sync({
				...input,
				page: { ...EMPTY_PAGE, matching: 2, total: 2, rows },
				items: rowItems(null, 2, new Set())
			});
			grid.key(key('Tab'));

			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/C.md', column: 2 });
		});

		it('should open a picker with Space', () => {
			const { grid } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 1 }, false);

			grid.key(key(' '));

			expect(grid.$editing.get()).toMatchObject({ column: 1, initialText: null });
		});

		it('should wrap Tab to the next row and Shift-Tab to the previous one', () => {
			const { grid } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 3 }, false);

			grid.key(key('Tab'));
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/B.md', column: 0 });

			grid.key(key('Tab', { shiftKey: true }));
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/A.md', column: 3 });

			grid.select({ path: 'Tasks/C.md', column: 3 }, false);
			grid.key(key('Tab'));
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/C.md', column: 3 });
		});

		it('should span a range with Shift and an arrow', () => {
			const { grid } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 1 }, false);

			grid.key(key('ArrowDown', { shiftKey: true }));
			grid.key(key('ArrowRight', { shiftKey: true }));

			expect(grid.isRange()).toBe(true);
			expect(grid.area()).toEqual({ top: 0, bottom: 1, left: 1, right: 2 });
		});

		it('should start editing on Enter, and with the key typed on a text cell', () => {
			const { grid } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 2 }, false);

			expect(grid.key(key('x'))).toBe(true);

			expect(grid.$editing.get()).toEqual({ path: 'Tasks/A.md', column: 2, initialText: 'x' });
			grid.stopEditing();
			grid.key(key('Enter'));
			expect(grid.$editing.get()?.initialText).toBeNull();
		});

		it('should add a row below on ⇧Enter, last below the last row', () => {
			const onAddRow = vi.fn();
			const { grid } = gridOver(ROWS, { onAddRow });

			grid.select({ path: 'Tasks/A.md', column: 1 }, false);
			grid.key(key('Enter', { shiftKey: true }));
			expect(onAddRow).toHaveBeenLastCalledWith(undefined, undefined, 'Tasks/A.md');

			grid.select({ path: 'Tasks/C.md', column: 0 }, false);
			grid.key(key('Enter', { shiftKey: true }));
			expect(onAddRow).toHaveBeenLastCalledWith(undefined, undefined, null);
			expect(grid.$editing.get()).toBeNull();
		});

		it('should name the next row with what is typed right after a new row is named, until the keys move', () => {
			const onAddRow = vi.fn();
			const { grid, renames, added } = gridOver(ROWS, { onAddRow });
			const named = (): void => {
				grid.startNaming('Tasks/C.md');
				grid.stopEditing();
				grid.noteNamed('Tasks/C.md');
			};

			named();
			grid.key(key('d'));
			expect(onAddRow).toHaveBeenCalledWith(undefined, undefined, null);
			grid.startNaming('Tasks/C.md');
			expect(grid.$editing.get()?.initialText).toBe('d');

			named();
			grid.paste('Dee\nEve');
			expect(renames).toEqual([]);
			expect(added.map((each) => each.title)).toEqual(['Dee', 'Eve']);

			named();
			grid.key(key('ArrowUp'));
			grid.key(key('ArrowDown'));
			grid.key(key('x'));
			expect(onAddRow).toHaveBeenCalledTimes(1);
			expect(grid.$editing.get()?.initialText).toBe('x');
		});

		it('should tick a checkbox with Space instead of editing it', () => {
			const { grid, writes } = gridOver();
			grid.select({ path: 'Tasks/B.md', column: 3 }, false);

			grid.key(key(' '));

			expect(grid.$editing.get()).toBeNull();
			expect(written(writes)).toEqual(['B.Done=false']);
		});

		it('should leave the keys to the editor while a cell edits', () => {
			const { grid } = gridOver();
			grid.startEditing({ path: 'Tasks/A.md', column: 2 }, null);

			expect(grid.key(key('ArrowDown'))).toBe(false);

			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/A.md', column: 2 });
		});

		it('should turn a range into its rows selected on Escape, then let go of them', () => {
			const { grid, input } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 1 }, false);
			grid.select({ path: 'Tasks/B.md', column: 1 }, true);

			grid.key(key('Escape'));
			expect([...input.selected]).toEqual(['Tasks/A.md', 'Tasks/B.md']);

			grid.key(key('Escape'));
			expect(input.selected.size).toBe(0);
		});

		it('should turn a selected cell into its row selected on Escape, then let go of it', () => {
			const { grid, input } = gridOver();
			grid.select({ path: 'Tasks/B.md', column: 2 }, false);

			grid.key(key('Escape'));
			expect([...input.selected]).toEqual(['Tasks/B.md']);

			grid.key(key('Escape'));
			expect(input.selected.size).toBe(0);
		});

		it('should open the selected cell’s row on ⌘Enter, and edit the cell on Enter', () => {
			const onOpen = vi.fn();
			const { grid } = gridOver(ROWS, { onOpen });
			grid.select({ path: 'Tasks/B.md', column: 0 }, false);

			grid.key(key('Enter', { metaKey: true }));
			expect(onOpen).toHaveBeenCalledWith('Tasks/B.md');
			expect(grid.$editing.get()).toBeNull();

			grid.key(key('Enter'));
			expect(grid.$editing.get()).toEqual({ path: 'Tasks/B.md', column: 0, initialText: null });
		});

		it('should move selected rows to Trash on Backspace', () => {
			const onTrash = vi.fn();
			const { grid, input } = gridOver(ROWS, { onTrash, selected: new Set(['Tasks/C.md']) });

			expect(grid.key(key('Backspace'))).toBe(true);

			expect(onTrash).toHaveBeenCalledWith(['Tasks/C.md']);
			// Kept: the rows leave the selection as they go to Trash, and a Cancel of the alert keeps them selected
			expect(input.selected.size).toBe(1);
		});

		it('should send ⌘V to the paste field without preventing it', () => {
			const { grid, host } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 1 }, false);

			expect(grid.key(key('v', { metaKey: true }))).toBe(false);

			expect(host.focusPaste).toHaveBeenCalled();
		});
	});

	describe('clear method', () => {
		it('should empty the range’s values but never a title', () => {
			const { grid, writes } = gridOver(ROWS);
			grid.select({ path: 'Tasks/A.md', column: 0 }, false);
			grid.select({ path: 'Tasks/B.md', column: 3 }, true);

			grid.clear();

			expect(written(writes)).toEqual([
				'A.Status=null',
				'A.Notes=null',
				'B.Status=null',
				'B.Notes=null',
				'B.Done=false'
			]);
		});
	});

	describe('copy method', () => {
		it('should copy the range as tab-separated text', () => {
			const { grid, host } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 0 }, false);
			grid.select({ path: 'Tasks/B.md', column: 2 }, true);

			grid.copy();

			expect(host.copy).toHaveBeenCalledWith('A\tTodo\tone\nB\tDone\ttwo', expect.any(String));
		});
	});

	describe('paste method', () => {
		it('should paste cells right and down from the cursor, renaming through the title column', () => {
			const { grid, writes, renames, host } = gridOver();
			grid.select({ path: 'Tasks/B.md', column: 0 }, false);

			grid.paste('Bee\tdone\nSea\ttodo');

			expect(renames).toEqual([
				['Tasks/B.md', 'Bee'],
				['Tasks/C.md', 'Sea']
			]);
			expect(written(writes)).toEqual(['B.Status=Done', 'C.Status=Todo']);
			expect(host.tellLeftOut).not.toHaveBeenCalled();
		});

		it('should add rows for the lines past the last row, with their cells', () => {
			const { grid, renames, added, host } = gridOver();
			grid.select({ path: 'Tasks/C.md', column: 0 }, false);

			grid.paste('Sea\nDee\tdone\n\nEve');

			expect(renames).toEqual([['Tasks/C.md', 'Sea']]);
			expect(added).toEqual([
				{ title: 'Dee', values: { Status: 'Done' } },
				{ title: 'Eve', values: {} }
			]);
			expect(host.tellLeftOut).not.toHaveBeenCalled();
		});

		it('should say what it left out: values past the last column, and those not of their column’s type', () => {
			const { grid, writes, host } = gridOver(ROWS, {
				columns: [...COLUMNS, { name: 'Pages', type: 'number' }]
			});
			grid.select({ path: 'Tasks/A.md', column: 3 }, false);

			grid.paste('yes\tmany\textra');

			expect(written(writes)).toEqual(['A.Done=true']);
			expect(host.tellLeftOut).toHaveBeenCalledWith(2);
		});

		it('should fill the whole range with one pasted value', () => {
			const { grid, writes } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 2 }, false);
			grid.select({ path: 'Tasks/C.md', column: 2 }, true);

			grid.paste('same');

			expect(written(writes)).toEqual(['A.Notes=same', 'B.Notes=same', 'C.Notes=same']);
		});
	});

	describe('fill methods', () => {
		it('should repeat the range’s values down the cells the handle passes', () => {
			const { grid, writes, host } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 1 }, false);
			grid.select({ path: 'Tasks/B.md', column: 1 }, true);

			grid.startFill();
			grid.fillTo({ line: 2, column: 1 });
			grid.endFill();

			expect(written(writes)).toEqual(['C.Status=Todo']);
			expect(grid.area()).toEqual({ top: 0, bottom: 2, left: 1, right: 1 });
			expect(host.focus).toHaveBeenCalled();
		});

		it('should show the handle only off the title and while nothing edits', () => {
			const { grid } = gridOver();
			grid.select({ path: 'Tasks/A.md', column: 0 }, false);
			expect(grid.fillCorner()).toBeNull();

			grid.select({ path: 'Tasks/A.md', column: 1 }, false);
			expect(grid.fillCorner()).not.toBeNull();

			grid.startEditing({ path: 'Tasks/A.md', column: 2 }, null);
			expect(grid.fillCorner()).toBeNull();
		});
	});

	describe('tick method', () => {
		it('should tick every row from the one ticked last with Shift', () => {
			const { grid, input } = gridOver();

			grid.tick('Tasks/A.md', false);
			grid.tick('Tasks/C.md', true);

			expect([...input.selected].sort()).toEqual(['Tasks/A.md', 'Tasks/B.md', 'Tasks/C.md']);
			expect(grid.$cursor.get()).toBeNull();
		});

		it('should untick every row from the header’s box while some are ticked', () => {
			const { grid, input } = gridOver();
			grid.tickAll();
			expect(input.selected.size).toBe(3);

			grid.tickAll();

			expect(input.selected.size).toBe(0);
		});
	});

	describe('focus method', () => {
		it('should put the cursor back where it was as focus left, unless a press chose another place', () => {
			const { grid } = gridOver();
			const cell = { path: 'Tasks/B.md', column: 2 };

			grid.select(cell, false);
			grid.blur();
			expect(grid.$cursor.get()).toBeNull();
			grid.focus();
			expect(grid.$cursor.get()).toBe(cell);

			grid.blur();
			grid.forgetPlace();
			grid.focus();
			expect(grid.$cursor.get()).toBeNull();
		});
	});

	describe('goOnPast method', () => {
		it('should put the cursor on the row after the ones moved to Trash, or before them at the end', () => {
			const { grid } = gridOver();

			grid.select({ path: 'Tasks/A.md', column: 2 }, false);
			grid.goOnPast(['Tasks/A.md', 'Tasks/B.md']);
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/C.md', column: 2 });

			grid.goOnPast(['Tasks/C.md']);
			expect(grid.$cursor.get()).toEqual({ path: 'Tasks/B.md', column: 2 });

			grid.goOnPast(['Tasks/A.md', 'Tasks/B.md', 'Tasks/C.md']);
			expect(grid.$cursor.get()).toBeNull();
		});
	});

	describe('takeEnding method', () => {
		it('should tell a press outside that closes a cell’s picker from one that leaves its text', () => {
			const { grid } = gridOver();

			grid.startEditing({ path: 'Tasks/A.md', column: 1 }, null);
			grid.notePress(false);
			expect(grid.takeEnding()).toBeNull();

			grid.startEditing({ path: 'Tasks/A.md', column: 2 }, null);
			grid.notePress(false);
			expect(grid.takeEnding()).toBe('outside');
		});

		it('should tell an edit ended by a key from one ended by a press, in the table or outside it, once', () => {
			const { grid } = gridOver();

			grid.noteKey(key('Tab', { shiftKey: true }));
			expect(grid.takeEnding()).toEqual({ key: 'Tab', shiftKey: true });
			expect(grid.takeEnding()).toBeNull();

			grid.notePress(false);
			expect(grid.takeEnding()).toBe('outside');

			// A press in the table, which the window tells of first
			grid.notePress(false);
			grid.notePress(true);
			expect(grid.takeEnding()).toBeNull();
		});
	});

	describe('lineOf method', () => {
		it('should find a row by a path it had, also while its rows show it at another it had', () => {
			const { grid } = gridOver(ROWS, {
				latestPath: (path) =>
					['Tasks/Older.md', 'Tasks/B.md'].includes(path) ? 'Tasks/New.md' : path
			});

			expect(grid.lineOf('Tasks/New.md')).toBe(1);
			expect(grid.lineOf('Tasks/Older.md')).toBe(1);
			expect(grid.lineOf('Tasks/Gone.md')).toBe(-1);
		});

		it('should tell the lines of a row in several groups apart', () => {
			const [a, b] = ROWS as [Row, Row, Row];
			const group = (value: string, count: number): RowGroup => ({ value, count, title: null });
			const groups = [group('Home', 2), group('Work', 1)];
			const rows = [a, b, a];
			const { grid } = gridOver(ROWS, {
				page: { ...EMPTY_PAGE, rows, groups, matching: 2 },
				items: rowItems(groups, rows.length, new Set())
			});
			const lines = [...grid.rowLines];

			grid.select(grid.cellOn(lines[2] ?? -1, 1) ?? { path: '', column: 0 }, false);
			expect(grid.area()).toEqual({ top: 2, bottom: 2, left: 1, right: 1 });
			grid.key(key('ArrowUp'));
			grid.key(key('ArrowUp'));
			expect(grid.area()).toEqual({ top: 0, bottom: 0, left: 1, right: 1 });
		});
	});
});
