import { describe, expect, it, vi } from 'vitest';
import { DataHistory } from './DataHistory';
import { WriteGateway, type TWriteParts } from './WriteGateway';

vi.mock('@/components', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/components')>()),
	tellError: vi.fn(),
	toasts: { add: vi.fn(), close: vi.fn() },
	toastWithUndo: vi.fn()
}));

/** A gateway over a workspace with `onDisk` files, logging what it does in order, with a real ⌘Z history */
function gateway(onDisk: string[] = []) {
	const log: string[] = [];
	const history = new DataHistory();
	const fake = {
		root: '/notes',
		openPages: {
			flushBelow: vi.fn(async (path: string) => {
				await Promise.resolve();
				log.push(`flush ${path}`);
			}),
			reload: vi.fn(),
			wrote: vi.fn()
		},
		tree: {
			has: (path: string) => onDisk.includes(path),
			refresh: vi.fn(() => {
				log.push('read tree');
				return Promise.resolve();
			}),
			refreshNamesSoon: vi.fn()
		},
		versions: { noteEdit: vi.fn(), refreshSoon: vi.fn() },
		history,
		places: { of: (targets: readonly (string | null)[]) => targets.filter((t) => t != null) }
	};
	const writes = new WriteGateway(fake as unknown as TWriteParts);
	return { writes, log, history, fake };
}

describe('WriteGateway class', () => {
	describe('run method', () => {
		it('should write the typing of the pages it changes before the op, and refresh once after', async () => {
			// Prepare
			const { writes, log, fake } = gateway(['Trip.md']);

			// Act
			await writes.run({
				flush: ['Trip.md', 'Trip'],
				send: () => {
					log.push('op');
					return Promise.resolve();
				},
				refresh: { paths: ['Trip.md'] }
			});

			// Assert
			expect(log).toEqual(['flush Trip.md', 'flush Trip', 'op']);
			expect(fake.openPages.reload).toHaveBeenCalledExactlyOnceWith(['Trip.md'], null);
			expect(fake.versions.noteEdit).toHaveBeenCalledOnce();
			expect(fake.versions.refreshSoon).toHaveBeenCalledOnce();
		});

		it('should read no file list after a write whose answer the tree took, such as a new page or a move', async () => {
			// Prepare: a page new to the tree, which would read the list
			const { writes, fake } = gateway([]);

			// Act
			await writes.run({
				send: () => Promise.resolve(),
				refresh: { paths: ['Trip.md'], isTreeTaken: true }
			});

			// Assert
			expect(fake.tree.refresh).not.toHaveBeenCalled();
			expect(fake.tree.refreshNamesSoon).not.toHaveBeenCalled();
			expect(fake.versions.refreshSoon).toHaveBeenCalledOnce();
		});

		it('should read only titles, icons and settings after a write that changed what is in files', async () => {
			const { writes, fake } = gateway(['Trip.md']);

			await writes.run({ send: () => Promise.resolve(), refresh: { paths: ['Trip.md'] } });

			expect(fake.tree.refresh).not.toHaveBeenCalled();
			expect(fake.tree.refreshNamesSoon).toHaveBeenCalledOnce();
		});

		it('should send an op with nothing to write first at once, in the order it was asked', () => {
			const { writes, log } = gateway();
			const op = (name: string) => () => {
				log.push(name);
				return Promise.resolve();
			};

			void writes.run({ send: op('first'), refresh: { paths: [] } });
			void writes.run({ send: op('second'), refresh: { paths: [] } });

			expect(log).toEqual(['first', 'second']);
		});

		it('should read the tree before it resolves when the op wrote a path new to it', async () => {
			const { writes, log } = gateway();

			await writes.run({ send: () => Promise.resolve(), refresh: { paths: ['Ideas.md'] } });
			log.push('resolved');

			expect(log).toEqual(['read tree', 'resolved']);
		});

		it('should record one step that ⌘Z takes back once', async () => {
			// Prepare
			const { writes, history } = gateway(['Tasks/database.yaml']);
			const undo = vi.fn(() => Promise.resolve());
			const makeUndo = vi.fn(() => ({ undo, redo: () => Promise.resolve(), places: ['Tasks'] }));

			// Act
			await writes.run({
				send: () => Promise.resolve('edited'),
				refresh: { paths: ['Tasks/database.yaml'] },
				undo: makeUndo
			});
			await history.undo();
			await history.undo();

			// Assert
			expect(makeUndo).toHaveBeenCalledOnce();
			expect(undo).toHaveBeenCalledOnce();
			expect(history.canUndo).toBe(false);
		});

		it('should leave nothing to take back and refresh nothing when the op is refused', async () => {
			// Prepare
			const { writes, history, fake } = gateway(['Tasks.md']);
			const undo = vi.fn(() => Promise.resolve());

			// Act
			const run = writes.run({
				send: () => Promise.reject(new Error('Changed since')),
				refresh: { paths: ['Tasks.md'] },
				undo: () => ({ undo, redo: () => Promise.resolve(), places: ['Tasks.md'] })
			});
			await expect(run).rejects.toThrow('Changed since');
			await history.undo();

			// Assert
			expect(undo).not.toHaveBeenCalled();
			expect(fake.versions.noteEdit).not.toHaveBeenCalled();
			expect(fake.openPages.reload).not.toHaveBeenCalled();
		});
	});
});
