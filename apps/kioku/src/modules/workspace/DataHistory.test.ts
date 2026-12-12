import { describe, expect, it, vi } from 'vitest';
import { toasts, toastWithUndo } from '@/components';
import { DataHistory, type TDataStep } from './DataHistory';

vi.mock('@/components', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/components')>()),
	tellError: vi.fn(),
	toasts: { add: vi.fn(), close: vi.fn() },
	toastWithUndo: vi.fn()
}));

/** A value written through the history on the page `place`, as `WorkspaceCx` writes a cell */
function cell(
	history: DataHistory,
	log: string[],
	place = 'Tasks'
): (from: string, to: string) => void {
	const set = (from: string, to: string): void => {
		log.push(to);
		const step: TDataStep = {
			undo: () => Promise.resolve(set(to, from)),
			redo: () => Promise.resolve(set(from, to)),
			places: [place]
		};
		history.record(step);
	};
	return set;
}

describe('DataHistory class', () => {
	it('should undo the last change first and redo it again, recording nothing while it does', async () => {
		// Prepare
		const history = new DataHistory();
		const log: string[] = [];
		const set = cell(history, log);
		set('a', 'b');
		set('b', 'c');

		// Act
		await history.undo();
		await history.undo();
		await history.redo();

		// Assert
		expect(log).toEqual(['b', 'c', 'b', 'a', 'b']);
		expect(history.canUndo).toBe(true);
		expect(history.canRedo).toBe(true);
	});

	it('should drop what was undone once a new change is recorded', async () => {
		const history = new DataHistory();
		const set = cell(history, []);
		set('a', 'b');
		await history.undo();

		set('a', 'x');

		expect(history.canRedo).toBe(false);
	});

	it('should undo the changes after joinNext as one step, the last first', async () => {
		// Prepare
		const history = new DataHistory();
		const log: string[] = [];
		const set = cell(history, log);
		set('a', 'b');
		history.joinNext();
		set('b', 'c');
		set('c', 'd');

		// Act
		await history.undo();

		// Assert
		expect(log).toEqual(['b', 'c', 'd', 'c', 'b']);
		expect(history.canUndo).toBe(true);
	});

	it('should drop a step whose undo is refused', async () => {
		const history = new DataHistory();
		history.record({
			undo: () => Promise.reject(new Error('Changed since')),
			redo: vi.fn(),
			places: ['Tasks']
		});

		await history.undo();

		expect(history.canUndo).toBe(false);
		expect(history.canRedo).toBe(false);
	});

	it('should put back the part of a joined step already undone when a later part is refused', async () => {
		// Prepare: a card's new column and its place in the column's order, as one step
		const history = new DataHistory();
		const log: string[] = [];
		const set = cell(history, log);
		history.joinNext();
		history.record({
			undo: () => Promise.reject(new Error('Changed since')),
			redo: vi.fn(),
			places: ['Tasks']
		});
		set('first', 'second');

		// Act
		await history.undo();

		// Assert: the order taken back and put back again, so the step is still as it was
		expect(log).toEqual(['second', 'first', 'second']);
		expect(history.canRedo).toBe(false);
	});

	it("should take back a step once when a toast's Undo took it back before ⌘Z", async () => {
		// Prepare
		const history = new DataHistory();
		const log: string[] = [];
		const set = cell(history, log);
		const trashed = await history.action(() => Promise.resolve(set('a', 'b')));
		set('b', 'c');

		// Act
		await history.undoStep(trashed as TDataStep);
		await history.undo();
		await history.undoStep(trashed as TDataStep);

		// Assert
		expect(log).toEqual(['b', 'c', 'a', 'b']);
		expect(history.canUndo).toBe(false);
	});

	it("should close a step's toast once ⌘Z takes the step back, so its Undo never does nothing", async () => {
		// Prepare
		vi.mocked(toastWithUndo).mockReturnValue('toast-1');
		const history = new DataHistory();
		const set = cell(history, []);
		const step = await history.action(() => Promise.resolve(set('a', 'b')));
		history.toast(step, { title: 'Changed', failure: "Couldn't undo" });

		// Act
		await history.undo();

		// Assert
		expect(toasts.close).toHaveBeenCalledWith('toast-1');
	});

	it("should make an action's writes one step and answer it for its toast, or nothing when it wrote nothing", async () => {
		// Prepare
		const history = new DataHistory();
		const log: string[] = [];
		const set = cell(history, log);
		set('a', 'b');

		// Act
		const step = await history.action(() => {
			set('b', 'c');
			set('c', 'd');
			return Promise.resolve();
		});
		const none = await history.action(() => Promise.resolve());
		await history.undoStep(step as TDataStep);

		// Assert
		expect(none).toBeNull();
		expect(log).toEqual(['b', 'c', 'd', 'c', 'b']);
		expect(history.canUndo).toBe(true);
	});

	it('should record an action as its own step, its writes recording nothing, which only its toast takes back without places', async () => {
		// Prepare
		const history = new DataHistory(
			() => true,
			() => 'Changes'
		);
		const log: string[] = [];
		const set = cell(history, log);

		// Act
		const step = await history.recordAction(() => {
			set('a', 'b');
			return Promise.resolve({
				undo: () => Promise.resolve(log.push('discard undone')),
				redo: () => Promise.resolve(log.push('discard redone')),
				places: []
			});
		});
		const canUndoByKeys = history.canUndo;
		await history.undoStep(step as TDataStep);

		// Assert
		expect(canUndoByKeys).toBe(false);
		expect(log).toEqual(['b', 'discard undone']);
		expect(history.canRedo).toBe(false);
	});

	it('should undo and redo only the steps whose place is on screen, the others waiting until it shows again', async () => {
		// Prepare
		let shown = 'Tasks';
		const history = new DataHistory((place) => place === shown);
		const log: string[] = [];
		cell(history, log, 'Tasks')('a', 'b');
		cell(history, log, 'Garden.md')('x', 'y');

		// Act
		shown = 'Tasks';
		await history.undo();
		const canUndoOnTasks = history.canUndo;
		shown = 'Notes.md';
		const canUndoElsewhere = history.canUndo;
		const canRedoElsewhere = history.canRedo;
		shown = 'Garden.md';
		await history.undo();

		// Assert
		expect(log).toEqual(['b', 'y', 'a', 'x']);
		expect(canUndoOnTasks).toBe(false);
		expect(canUndoElsewhere).toBe(false);
		expect(canRedoElsewhere).toBe(false);
		expect(history.canRedo).toBe(true);
	});

	it('should redo a step on ⌘⇧Z pressed while its undo, which leaves its page, is on its way', async () => {
		// Prepare: a duplicate shown in the tab, whose undo closes the tab before it is done
		let shown = 'Van list 2.md';
		const history = new DataHistory((place) => place === shown);
		const log: string[] = [];
		let finish = (): void => {};
		history.record({
			undo: async () => {
				log.push('removed');
				shown = '';
				await new Promise<void>((resolve) => {
					finish = resolve;
				});
			},
			redo: () => Promise.resolve(log.push('back')),
			places: ['Van list.md', 'Van list 2.md']
		});

		// Act
		const undone = history.undo();
		await vi.waitFor(() => expect(log).toEqual(['removed']));
		const redone = history.redo();
		finish();
		await Promise.all([undone, redone]);

		// Assert
		expect(log).toEqual(['removed', 'back']);
	});
});
