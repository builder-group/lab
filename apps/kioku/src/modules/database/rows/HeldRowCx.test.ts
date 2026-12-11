import { createState } from 'feature-state';
import { describe, expect, it, vi } from 'vitest';
import { PathFollower } from '../../workspace';
import { HeldRowCx } from './HeldRowCx';

type TWorkspace = ConstructorParameters<typeof HeldRowCx>[0];

/** A view's held row in a workspace listing `files`, its rows read by `cx.read` */
function heldRow() {
	const files = new Set<string>();
	const $files = createState<readonly string[]>([]);
	const paths = new PathFollower(
		(path) => files.has(path),
		() => null,
		() => undefined
	);
	const $peek = createState<{ path: string } | null>(null);
	let revision = 0;
	const tree = { $files, has: (path: string) => files.has(path), knowTitle: vi.fn() };
	const cx = new HeldRowCx({ paths, tree, $peek } as unknown as TWorkspace, () => ++revision);
	cx.mount();
	/** Writes or removes a file, as the tree lists it */
	const list = (path: string, isThere: boolean): void => {
		if (isThere) {
			files.add(path);
		} else {
			files.delete(path);
		}
		$files.set([...files]);
	};
	/** Adds a row, whose file is at `Books/untitled.md` */
	const add = async (isMade = true): Promise<string> => {
		let standIn = '';
		await cx.add(
			'Books',
			{ group: null, below: null, isNamed: true },
			async (arriving, onValues) => {
				standIn = arriving.path;
				onValues({ Status: 'Done' });
				if (isMade) {
					arriving.arrive('Books/untitled.md');
					list('Books/untitled.md', true);
				}
				return isMade;
			}
		);
		return standIn;
	};
	/** The rows asked for last arrive */
	const readRows = (): void => cx.read(revision);
	return { cx, paths, $peek, add, list, readRows };
}

describe('HeldRowCx class', () => {
	it('should hold a row from before it is made until the keys leave it', async () => {
		// Prepare
		const { cx, add, readRows } = heldRow();

		// Act
		const adding = add();
		expect(cx.$row.get()).toMatchObject({ group: null, below: null, isNamed: true });
		const path = await adding;
		cx.focus(path);
		readRows();

		// Assert
		expect(cx.$row.get()).toMatchObject({ path, properties: { Status: 'Done' } });
		cx.focus('Books/untitled.md');
		expect(cx.$row.get()).not.toBeNull();
		cx.focus('Books/Dune.md');
		expect(cx.$row.get()).toBeNull();
	});

	it('should keep an edited row in its place while the keys go on in it, until they leave it or it is gone', async () => {
		const { cx, list, readRows } = heldRow();
		const kept = { group: null, below: 'Books/Dune.md', properties: {} };
		list('Books/Emma.md', true);

		await cx.write('Books/Emma.md', Promise.resolve(), kept);
		expect(cx.$row.get()).toBeNull();

		cx.focus('Books/Emma.md', 1);
		await cx.write('Books/Emma.md', Promise.resolve(), kept);
		cx.focus('Books/Emma.md', 2);
		readRows();
		expect(cx.$row.get()).toMatchObject({ path: 'Books/Emma.md', below: 'Books/Dune.md' });
		list('Books/Emma.md', false);
		expect(cx.$row.get()).toBeNull();

		list('Books/Emma.md', true);
		await cx.write('Books/Emma.md', Promise.resolve(), kept);
		cx.focus('Books/Emma.md', 3);
		readRows();
		cx.focus(null);
		expect(cx.$row.get()).toBeNull();

		// Where the keys stay on its cell, it goes at once
		cx.focus('Books/Emma.md', 1);
		await cx.write('Books/Emma.md', Promise.resolve(), kept);
		readRows();
		expect(cx.$row.get()).toBeNull();
	});

	it('should hold a row left until the rows read show what was written', async () => {
		const { cx, add, readRows } = heldRow();
		const path = await add();
		cx.focus(path);
		readRows();

		const renaming = cx.write(path, Promise.resolve());
		cx.focus(null);
		expect(cx.$row.get()).not.toBeNull();
		await renaming;
		expect(cx.$row.get()).not.toBeNull();
		readRows();
		expect(cx.$row.get()).toBeNull();
	});

	it('should hold a row while the peek shows it, also under its new name', async () => {
		const { cx, paths, $peek, add, readRows } = heldRow();
		const adding = add();
		$peek.set({ path: 'Books/untitled.md' });
		await adding;
		readRows();
		expect(cx.$row.get()).not.toBeNull();

		paths.follow('Books/untitled.md', 'Books/dune.md');
		$peek.set({ path: 'Books/dune.md' });
		expect(cx.$row.get()).not.toBeNull();
		$peek.set(null);
		expect(cx.$row.get()).toBeNull();
	});

	it('should let go of a row that couldn’t be made, and of one whose file is gone', async () => {
		const { cx, add, list, readRows } = heldRow();
		await add(false);
		expect(cx.$row.get()).toBeNull();
		readRows();

		cx.focus(await add());
		list('Books/untitled.md', false);
		expect(cx.$row.get()).toBeNull();
	});

	it('should make a row only once the one named before it shows, though both are held from their press', async () => {
		const { cx, add, readRows } = heldRow();
		const make = vi.fn(() => Promise.resolve(true));
		const row = { group: null, below: null, isNamed: true };
		const first = await add();

		const adding = cx.add('Books', row, make);
		expect(cx.$row.get()?.path).not.toBe(first);
		await Promise.resolve();
		expect(make).not.toHaveBeenCalled();
		readRows();
		await adding;
		expect(make).toHaveBeenCalledOnce();

		// Not for a view that reads no more rows
		const last = cx.add('Books', row, make);
		cx.release();
		await last;
		expect(make).toHaveBeenCalledTimes(2);
	});
});
