import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/environment';
import { parentPath } from './page-file';
import { buildTree, withChange } from './tree';

// Paths as Rust lists them, in the sidebar's order (`file_entries`): a name without a dot is a folder, a database when it holds a database.yaml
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
