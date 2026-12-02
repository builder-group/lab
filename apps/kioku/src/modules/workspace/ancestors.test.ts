import { describe, expect, it } from 'vitest';
import type { FileEntry, FileKind } from '@/environment';
import { pageAncestors } from './ancestors';
import { buildTree } from './tree';

describe('pageAncestors function', () => {
	it('should open databases, pages with subpages by their title, and nothing for plain folders', () => {
		const entry = (path: string, kind: FileKind, companion: string | null): FileEntry => ({
			path,
			isDir: kind === 'folder' || kind === 'database',
			kind,
			companion,
			isHidden: false,
			link: null,
			templateOf: null
		});
		const entries = [
			entry('Journal', 'folder', 'Journal.md'),
			entry('Journal/Trips', 'folder', 'Journal/Trips.md'),
			entry('Journal/Trips.md', 'page', 'Journal/Trips'),
			entry('Journal/Trips/Books', 'database', 'Journal/Trips/Books.md'),
			entry('Journal/Trips/Books/database.yaml', 'attachment', null),
			entry('Journal/Trips/Books/Dune.md', 'page', 'Journal/Trips/Books/Dune')
		];
		const paths = new Set(entries.map((e) => e.path));
		const tree = buildTree(entries, (path) => path.split('/').pop() ?? path);
		const files = {
			$tree: { get: () => tree },
			has: (path: string) => paths.has(path),
			entry: (path: string) => entries.find((e) => e.path === path) ?? null,
			pageTitle: (path: string) => (path.split('/').pop() ?? path).replace(/\.md$/, ' page')
		};

		const ancestors = pageAncestors('Journal/Trips/Books/Dune.md', files);

		expect(ancestors.map((a) => [a.title, a.target, a.kind])).toEqual([
			['Journal', null, 'folder'],
			['Trips page', 'Journal/Trips.md', 'page'],
			['Books', 'Journal/Trips/Books', 'database']
		]);
		expect(pageAncestors('Top.md', files)).toEqual([]);
	});
});
