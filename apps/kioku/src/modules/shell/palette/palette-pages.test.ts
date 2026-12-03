import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/environment';
import { palettePages, rankPages } from './palette-pages';

const file = (path: string): FileEntry => ({
	path,
	isDir: false,
	kind: 'attachment',
	companion: null,
	isHidden: false,
	link: null,
	templateOf: null
});
const page = (path: string): FileEntry => ({
	path,
	isDir: false,
	kind: 'page',
	companion: path.slice(0, -3),
	isHidden: false,
	link: null,
	templateOf: null
});
const database = (path: string): FileEntry => ({
	path,
	isDir: true,
	kind: 'database',
	companion: `${path}.md`,
	isHidden: false,
	link: null,
	templateOf: null
});

describe('palettePages', () => {
	it('should list a database before the page of its name and leave out templates and the import report', () => {
		const pages = palettePages(
			[
				page('imported-from-notion.md'),
				database('Projects'),
				page('Projects.md'),
				file('Projects/database.yaml'),
				page('Projects/Garden.md'),
				{ ...page('Projects/_templates/Project.md'), templateOf: 'Projects' },
				page('Notes.md')
			],
			(path) => (path.split('/').pop() ?? path).replace(/\.md$/, '')
		);
		expect(pages.map((page) => page.path)).toEqual(['Projects', 'Projects/Garden.md', 'Notes.md']);
	});
});

describe('rankPages', () => {
	it('should rank a title prefix above a word prefix and a substring, and stop at the limit', () => {
		const pages = ['Spill notes', 'Rapid pilot', 'Pillow fort', 'Notes'].map((title) => ({
			path: `${title}.md`,
			title
		}));
		expect(rankPages(pages, 'pil', 10).map((hit) => hit.path)).toEqual([
			'Pillow fort.md',
			'Rapid pilot.md',
			'Spill notes.md'
		]);
		expect(rankPages(pages, 'pil', 1)).toEqual([{ path: 'Pillow fort.md', positions: [0, 1, 2] }]);
	});

	it('should put pages opened lately first within a kind of match, after a title that is the query', () => {
		const pages = [
			'Weekly Review DB',
			'Weekly Review & Retro',
			'Weekly review',
			'Notes on a weekly review'
		].map((title) => ({ path: `${title}.md`, title }));
		const recent = ['Notes on a weekly review.md', 'Weekly Review & Retro.md'];

		expect(rankPages(pages, 'weekly review', 10, { recent }).map((hit) => hit.path)).toEqual([
			'Weekly review.md',
			'Weekly Review & Retro.md',
			'Weekly Review DB.md',
			'Notes on a weekly review.md'
		]);
	});

	it('should rank pages edited last next, after the pages opened lately', () => {
		const pages = [
			'Focus Kit/Weekly Review DB',
			'Focus Kit (2.0)/Weekly Review DB',
			'Cycles/Weekly Review & Retro',
			'Cycles/Weekly Review & Retro/30.11 - 06.12'
		].map((path) => ({ path, title: path.split('/').pop() ?? path }));
		const edited = new Map(
			[
				'Cycles/Weekly Review & Retro/30.11 - 06.12',
				'Cycles/Weekly Review & Retro',
				'Focus Kit (2.0)/Weekly Review DB',
				'Focus Kit/Weekly Review DB'
			].map((path, i) => [path, i])
		);
		const recent = ['Focus Kit/Weekly Review DB'];

		expect(
			rankPages(pages, 'weekly review', 10, { edited, recent }).map((hit) => hit.path)
		).toEqual([
			'Focus Kit/Weekly Review DB',
			'Cycles/Weekly Review & Retro',
			'Focus Kit (2.0)/Weekly Review DB'
		]);
	});

	it('should rank a page in an archive folder by its match and recency, as Notion does, without guessing from names', () => {
		const pages = ['Archive/Garden plan.md', 'Projects/Garden plan.md'].map((path) => ({
			path,
			title: 'Garden plan'
		}));
		const edited = new Map([
			['Projects/Garden plan.md', 0],
			['Archive/Garden plan.md', 1]
		]);
		const ranked = (recent: string[]): string[] =>
			rankPages(pages, 'garden', 10, { edited, recent }).map((hit) => hit.path);

		expect(ranked([])).toEqual(['Projects/Garden plan.md', 'Archive/Garden plan.md']);
		expect(ranked(['Archive/Garden plan.md'])).toEqual([
			'Archive/Garden plan.md',
			'Projects/Garden plan.md'
		]);
	});
});
