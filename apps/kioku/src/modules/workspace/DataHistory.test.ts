import { describe, expect, it, vi } from 'vitest';
import { DataHistory, type TDataStep } from './DataHistory';

vi.mock('@/components', () => ({ tellError: vi.fn() }));

/** A value written through the history, as `WorkspaceCx` writes a cell */
function cell(history: DataHistory, log: string[]): (from: string, to: string) => void {
	const set = (from: string, to: string): void => {
		log.push(to);
		const step: TDataStep = {
			undo: () => Promise.resolve(set(to, from)),
			redo: () => Promise.resolve(set(from, to))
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
		history.record({ undo: () => Promise.reject(new Error('Changed since')), redo: vi.fn() });

		await history.undo();

		expect(history.canUndo).toBe(false);
		expect(history.canRedo).toBe(false);
	});

	it("should take back a step once when a toast's Undo took it back before ⌘Z", async () => {
		// Prepare
		const history = new DataHistory();
		const log: string[] = [];
		const set = cell(history, log);
		set('a', 'b');
		const trashed = history.latest;
		set('b', 'c');

		// Act
		await history.undoStep(trashed as TDataStep);
		await history.undo();
		await history.undoStep(trashed as TDataStep);

		// Assert
		expect(log).toEqual(['b', 'c', 'a', 'b']);
		expect(history.canUndo).toBe(false);
	});
});
