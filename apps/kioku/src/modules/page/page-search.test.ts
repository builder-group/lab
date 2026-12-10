import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/environment';
import { matchPages, targetIcon, visitedTargets, type TLinkTree } from './page-search';

const entry = (path: string, kind: FileEntry['kind'], companion: string | null): FileEntry => ({
	path,
	isDir: kind === 'database',
	kind,
	companion,
	isHidden: false,
	link: null,
	templateOf: null
});

// Two same-titled pages in old template folders, and a database introduced by a page of a like title
const FILES = [
	entry('templates/weekly-review-db.md', 'page', null),
	entry('templates-2/weekly-review-db.md', 'page', null),
	entry('cycles/weekly-review.md', 'page', 'cycles/weekly-review'),
	entry('cycles/weekly-review', 'database', 'cycles/weekly-review.md')
];
const TITLES: Record<string, string> = {
	'templates/weekly-review-db.md': 'Weekly Review DB',
	'templates-2/weekly-review-db.md': 'Weekly Review DB',
	'cycles/weekly-review.md': 'Weekly Review & Retro',
	'cycles/weekly-review': 'Weekly Review & Retro'
};
const TREE: TLinkTree = {
	pageTitle: (path) => TITLES[path] ?? path,
	entry: (path) => FILES.find((f) => f.path === path) ?? null
};
const PAGES = [
	'templates/weekly-review-db.md',
	'templates-2/weekly-review-db.md',
	'cycles/weekly-review.md'
];

describe('matchPages', () => {
	it("should put the page visited last first among equal matches, a database's visit counting for its page", () => {
		// Visiting the database records its folder, which the link names by the page introducing it
		const recent = visitedTargets(['cycles/weekly-review'], TREE);

		const found = matchPages(PAGES, 'weekly rev', TREE.pageTitle, 8, recent);

		expect(found[0]).toBe('cycles/weekly-review.md');
		// Before anything is typed, the pages visited lately lead too
		expect(matchPages(PAGES, '', TREE.pageTitle, 8, recent)[0]).toBe('cycles/weekly-review.md');
		// And the database's own icon stands for the page that introduces it
		expect(targetIcon(TREE, 'cycles/weekly-review.md')).toEqual({
			path: 'cycles/weekly-review.md',
			companion: 'cycles/weekly-review',
			kind: 'database'
		});
	});
});
