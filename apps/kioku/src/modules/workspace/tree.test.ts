import { describe, expect, it } from 'vitest';
import { buildTree } from './tree';

const entries = (paths: string[]): { path: string; isDir: boolean }[] =>
	paths.map((path) => ({ path, isDir: !path.includes('.') }));

describe('sidebar tree', () => {
	it('should show a page and its folder of subpages as one row', () => {
		const tree = buildTree(entries(['Trips', 'Trips.md', 'Trips/Lisbon.md', 'Notes.md']));
		expect(tree.map((n) => [n.kind, n.path, n.companion])).toEqual([
			['page', 'Notes.md', undefined],
			['page', 'Trips.md', 'Trips']
		]);
		expect(tree[1]?.children.map((n) => n.path)).toEqual(['Trips/Lisbon.md']);
	});

	it('should fold a page next to a database into the database', () => {
		const tree = buildTree(
			entries(['Pillars', 'Pillars.md', 'Pillars/database.yaml', 'Pillars/Health.md'])
		);
		expect(tree.map((n) => [n.kind, n.path, n.companion])).toEqual([
			['database', 'Pillars', 'Pillars.md']
		]);
	});

	it('should list the pages a parent orders first, the rest after them by title', () => {
		const files = entries([
			'Trips',
			'Trips.md',
			'Trips/Lisbon.md',
			'Trips/Porto.md',
			'Trips/Faro.md',
			'Trips/Évora.md',
			'Notes.md',
			'Reading'
		]);
		const tree = buildTree(files, {
			'': ['Trips', 'Reading'],
			'Trips': ['porto', 'Gone', 'evora']
		});
		expect(tree.map((n) => n.path)).toEqual(['Trips.md', 'Reading', 'Notes.md']);
		expect(tree[0]?.children.map((n) => n.title)).toEqual(['Porto', 'Évora', 'Faro', 'Lisbon']);
	});
});
