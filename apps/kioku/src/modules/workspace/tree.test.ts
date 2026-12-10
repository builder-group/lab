import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/environment';
import { parentPath } from './page-file';
import { buildTree, withChange, withMoves, type TShownMove } from './tree';

// Paths as Rust lists them, in the sidebar's order (`file_entries`): a name without a dot is a folder, a database when
// it holds a database.yaml A write's answer without titles or icons
const NO_NAMES = { titles: { shown: {}, written: {} }, icons: {} };

const entries = (paths: string[]): FileEntry[] =>
	paths.map((path) => {
		const isDir = !path.includes('.');
		const isPage = path.endsWith('.md');
		const isDatabase = paths.includes(`${path}/database.yaml`);
		return {
			path,
			isDir,
			kind: isDir ? (isDatabase ? 'database' : 'folder') : isPage ? 'page' : 'attachment',
			companion: isDir ? `${path}.md` : isPage ? path.slice(0, -3) : null,
			isHidden: false,
			link: null,
			templateOf: null
		};
	});

// The titles Rust reads for these pages, which have no `title:`: their file names
const title = (path: string): string => (path.split('/').pop() ?? path).replace(/\.md$/, '');

describe('sidebar tree', () => {
	it('should show a page and its folder of subpages as one row', () => {
		const tree = buildTree(entries(['Notes.md', 'Trips', 'Trips/Lisbon.md', 'Trips.md']), title);
		expect(tree.map((n) => [n.kind, n.path, n.companion])).toEqual([
			['page', 'Notes.md', undefined],
			['page', 'Trips.md', 'Trips']
		]);
		expect(tree[1]?.children.map((n) => n.path)).toEqual(['Trips/Lisbon.md']);
	});

	it('should fold a page next to a database into the database', () => {
		const tree = buildTree(
			entries(['Pillars', 'Pillars.md', 'Pillars/database.yaml', 'Pillars/Health.md']),
			title
		);
		expect(tree.map((n) => [n.kind, n.path, n.companion])).toEqual([
			['database', 'Pillars', 'Pillars.md']
		]);
	});
});

describe('withChange', () => {
	// Entries at `paths` with the entry before each in its folder, by path
	const placed = (paths: Record<string, string | null>) =>
		entries(Object.keys(paths)).map((entry) => ({ ...entry, after: paths[entry.path] ?? null }));

	// A page placed among its siblings moves nothing, so only its answer says its place, before the list is read again
	it('should move an entry listed already to where Rust placed it, with what is below it', () => {
		const files = entries(['Garden.md', 'Notes.md', 'Notes', 'Notes/Ideas.md', 'Trips.md']);

		const next = withChange(files, {
			names: NO_NAMES,
			gone: [],
			entries: placed({ 'Notes.md': 'Trips.md', 'Notes': 'Notes.md', 'Notes/Ideas.md': null })
		});

		expect(next.map((entry) => entry.path)).toEqual([
			'Garden.md',
			'Trips.md',
			'Notes.md',
			'Notes',
			'Notes/Ideas.md'
		]);
	});

	it("should put a write's new entries where Rust placed them and drop what is gone with what is below it", () => {
		const files = entries([
			'Trips',
			'Trips/Porto.md',
			'Trips/Old',
			'Trips/Old/Map.png',
			'Trips.md',
			'Notes.md'
		]);

		const next = withChange(files, {
			names: NO_NAMES,
			gone: ['Trips/Old'],
			entries: placed({
				'Trips': null,
				'Trips/Faro.md': null,
				'Trips/Lisbon': 'Trips/Porto.md',
				'Trips/Lisbon/Food.md': null,
				'Zurich.md': 'Notes.md'
			})
		});

		expect(next.map((entry) => entry.path)).toEqual([
			'Trips',
			'Trips/Faro.md',
			'Trips/Porto.md',
			'Trips/Lisbon',
			'Trips/Lisbon/Food.md',
			'Trips.md',
			'Notes.md',
			'Zurich.md'
		]);
		expect(next.every((entry) => !('after' in entry))).toBe(true);
	});

	it('should move a database folder of thousands of rows into another folder, in order', () => {
		// Prepare: `Life/Tasks`, a database of 1,500 rows each with a folder of its files, moved into `Archive`
		const rows = Array.from({ length: 1500 }, (_, i) => `row-${String(i).padStart(4, '0')}`);
		const below = (folder: string): string[] => [
			`${folder}/database.yaml`,
			...rows.flatMap((row) => [
				`${folder}/${row}`,
				`${folder}/${row}/photo.png`,
				`${folder}/${row}.md`
			])
		];
		const files = entries([
			'Archive',
			'Archive.md',
			'Life',
			'Life/Tasks',
			...below('Life/Tasks'),
			'Life.md'
		]);
		const moved = ['Archive/Tasks', ...below('Archive/Tasks')];
		// Each with the one before it in its folder, as Rust places them
		const after: Record<string, string | null> = { Archive: null };
		const lastIn = new Map<string, string>();
		for (const path of moved) {
			const folder = parentPath(path);
			after[path] = lastIn.get(folder) ?? null;
			lastIn.set(folder, path);
		}

		// Act
		const next = withChange(files, {
			names: NO_NAMES,
			gone: ['Life/Tasks'],
			entries: placed(after)
		});

		// Assert
		expect(next.map((entry) => entry.path)).toEqual([
			'Archive',
			...moved,
			'Archive.md',
			'Life',
			'Life.md'
		]);
	});
});

describe('withMoves', () => {
	const tree = () =>
		buildTree(
			entries([
				'Books',
				'Books/database.yaml',
				'Books.md',
				'Trips',
				'Trips/Faro.md',
				'Trips/Porto.md',
				'Trips.md',
				'Notes.md',
				'Apples.md'
			]),
			title
		);
	const shown = (moves: [string, TShownMove][]) => {
		const nodes = withMoves(tree(), new Map(moves));
		const rows = (list: typeof nodes): string[] =>
			list.flatMap((n) => [`${n.path}${n.isMoving === true ? ' …' : ''}`, ...rows(n.children)]);
		return rows(nodes);
	};

	it('should show a page where a drop puts it, marked as moving, and leave the rest as they are', () => {
		expect(shown([['Notes.md', { folder: 'Trips', index: 1 }]])).toEqual([
			'Books',
			'Trips.md',
			'Trips/Faro.md',
			'Notes.md …',
			'Trips/Porto.md',
			'Apples.md'
		]);
	});

	it('should show a page moved without a place where the title order puts it', () => {
		expect(shown([['Apples.md', { folder: 'Trips', index: null }]])).toEqual([
			'Books',
			'Trips.md',
			'Apples.md …',
			'Trips/Faro.md',
			'Trips/Porto.md',
			'Notes.md'
		]);
	});

	it('should show nothing of a move into a database, into the page itself or of a path no longer there', () => {
		expect(shown([['Notes.md', { folder: 'Books', index: null }]])).not.toContain('Notes.md');
		expect(shown([['Trips.md', { folder: 'Trips', index: 0 }]])).toEqual(shown([]));
		expect(shown([['Gone.md', { folder: '', index: 0 }]])).toEqual(shown([]));
	});
});
