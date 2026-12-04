import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/environment';
import { buildTree } from './tree';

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
