import { describe, expect, it } from 'vitest';
import { pageAncestors } from './ancestors';
import { buildTree } from './tree';

describe('pageAncestors function', () => {
	it('should open databases, pages with subpages and nothing for plain folders', () => {
		const entries = [
			{ path: 'Journal', isDir: true },
			{ path: 'Journal/Trips', isDir: true },
			{ path: 'Journal/Trips.md', isDir: false },
			{ path: 'Journal/Trips/Books', isDir: true },
			{ path: 'Journal/Trips/Books/database.yaml', isDir: false },
			{ path: 'Journal/Trips/Books/Dune.md', isDir: false }
		];
		const paths = new Set(entries.map((e) => e.path));
		const ancestors = pageAncestors('Journal/Trips/Books/Dune.md', buildTree(entries), (p) =>
			paths.has(p)
		);
		expect(ancestors.map((a) => [a.title, a.target, a.kind])).toEqual([
			['Journal', null, 'folder'],
			['Trips', 'Journal/Trips.md', 'page'],
			['Books', 'Journal/Trips/Books', 'database']
		]);
		expect(pageAncestors('Top.md', [], () => false)).toEqual([]);
	});
});
