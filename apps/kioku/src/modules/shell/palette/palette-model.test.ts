import { describe, expect, it } from 'vitest';
import { FileTextIcon } from '@/components';
import {
	enterVerb,
	placeholderOf,
	rankNamed,
	shownGroups,
	trailWithin,
	typedOrder,
	type TItem,
	type TItemKind
} from './palette-model';
import { scopeOf } from './palette-screen';

const item = (label: string, kind: TItemKind = 'action', keywords?: string[]): TItem => ({
	id: label,
	kind,
	icon: FileTextIcon,
	label,
	keywords,
	run: () => {}
});
const NONE = {
	pages: [],
	actions: [],
	isActionNamed: false,
	settings: [],
	changes: [],
	versions: [],
	byText: [],
	partial: []
};
const labels = (groups: { label: string }[]): string[] => groups.map((group) => group.label);

describe('palette model', () => {
	describe('scopeOf function', () => {
		it('should open with a chip in settings and Versions, and none where it searches the pages', () => {
			expect(scopeOf({ kind: 'settings' })).toBe('settings');
			expect(scopeOf({ kind: 'versions' })).toBe('versions');
			expect(scopeOf({ kind: 'database', path: 'books', name: 'Books' })).toBeNull();
			expect(scopeOf({ kind: 'page', path: 'a.md' })).toBeNull();
			expect(scopeOf({ kind: 'home' })).toBeNull();
			expect(scopeOf({ kind: 'empty' })).toBeNull();
		});
	});

	it('should word the field by its chip', () => {
		expect(placeholderOf(null)).toBe('Search or run an action');
		expect(placeholderOf('settings')).toBe('Search settings');
		expect(placeholderOf('versions')).toBe('Search versions');
	});

	it('should name what ↵ does by the row', () => {
		expect(enterVerb(item('Garden', 'page'))).toBe('Open');
		expect(enterVerb(item('New page', 'action'))).toBe('Run');
		expect(enterVerb(item('Theme', 'setting'))).toBe('Go to setting');
		expect(enterVerb(undefined)).toBe('Open');
	});

	describe('rankNamed function', () => {
		it('should rank names before other words and say when the query names one', () => {
			const ranked = rankNamed(
				[item('Show versions', 'action', ['changes']), item('Change log', 'action')],
				'chang'
			);
			expect(ranked.items.map((i) => i.label)).toEqual(['Change log', 'Show versions']);
			expect(ranked.isNamed).toBe(true);
		});

		it('should not take a query inside a word for naming an action', () => {
			expect(rankNamed([item('Show versions', 'action', ['changes'])], 'hange').isNamed).toBe(
				false
			);
		});
	});

	describe('typedOrder function', () => {
		it('should list actions above pages only when the query names one', () => {
			const groups = { ...NONE, pages: [item('Garden', 'page')], actions: [item('New page')] };
			expect(labels(shownGroups(typedOrder(groups), 'x'))).toEqual(['Pages', 'Actions']);
			expect(labels(shownGroups(typedOrder({ ...groups, isActionNamed: true }), 'x'))).toEqual([
				'Actions',
				'Pages'
			]);
		});

		it('should list a database’s rows before the other pages and its actions after them, whatever the query names', () => {
			const groups = {
				...NONE,
				database: {
					name: 'Books',
					rows: [item('Filtered light', 'page')],
					actions: [item('Filter…')]
				},
				pages: [item('Filing', 'page')]
			};
			expect(labels(shownGroups(typedOrder(groups), 'fil'))).toEqual([
				'Books',
				'Pages',
				'This database'
			]);
		});

		it('should tell changes of one title apart by their parents, as it does pages', () => {
			const change = (folder: string, title: string): TItem => ({
				...item('Today', 'change'),
				id: folder,
				ancestors: [{ folder, title, target: null, kind: 'folder' }]
			});
			const groups = { ...NONE, changes: [change('daily', 'Daily'), change('days', 'Days')] };

			const [shown] = shownGroups(typedOrder(groups), 'today');

			expect(shown?.items.map((found) => found.trailDepth)).toEqual([2, 2]);
		});

		it('should put the group with a name that is the query first', () => {
			const groups = {
				...NONE,
				pages: [item('Theme ideas', 'page')],
				settings: [item('Theme', 'setting')]
			};
			expect(labels(shownGroups(typedOrder(groups), 'theme'))).toEqual(['Settings', 'Pages']);
		});
	});

	describe('trailWithin function', () => {
		const ancestor = (folder: string, title: string) =>
			({ folder, title, target: folder, kind: 'database' }) as const;
		const trail = [
			ancestor('work', 'Work'),
			ancestor('work/books', 'Books'),
			ancestor('work/books/sci-fi', 'Sci-fi')
		];

		it('should keep only what is inside the database, whose name its group already says', () => {
			expect(trailWithin(trail, 'work/books').map((a) => a.title)).toEqual(['Sci-fi']);
		});
	});
});
