import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/environment';
import { palettePages, rankPages } from './palette-pages';

const file = (path: string): FileEntry => ({ path, isDir: false });
const folder = (path: string): FileEntry => ({ path, isDir: true });

describe('palettePages', () => {
	it('should list a database before the page of its name and leave out templates and the import report', () => {
		const pages = palettePages([
			file('Imported from Notion.md'),
			folder('Projects'),
			file('Projects.md'),
			file('Projects/database.yaml'),
			file('Projects/Garden.md'),
			file('Templates/Projects/Project.md'),
			file('Notes.md')
		]);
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
			'Fokus Framework/Weekly Review DB',
			'Fokus Framework (2.0)/Weekly Review DB',
			'Cycles/Weekly Review & Retro',
			'Cycles/Weekly Review & Retro/30.11 - 06.12'
		].map((path) => ({ path, title: path.split('/').pop() ?? path }));
		const edited = new Map(
			[
				'Cycles/Weekly Review & Retro/30.11 - 06.12',
				'Cycles/Weekly Review & Retro',
				'Fokus Framework (2.0)/Weekly Review DB',
				'Fokus Framework/Weekly Review DB'
			].map((path, i) => [path, i])
		);
		const recent = ['Fokus Framework/Weekly Review DB'];

		expect(
			rankPages(pages, 'weekly review', 10, { edited, recent }).map((hit) => hit.path)
		).toEqual([
			'Fokus Framework/Weekly Review DB',
			'Cycles/Weekly Review & Retro',
			'Fokus Framework (2.0)/Weekly Review DB'
		]);
	});

	it('should put pages put away after all others, whatever their match', () => {
		const pages = ['Deprecated/Plan.md', 'Projects/Garden plan.md'].map((path) => ({
			path,
			title: path.split('/').pop()?.replace('.md', '') ?? path
		}));
		const isRetired = (path: string): boolean => path.startsWith('Deprecated/');

		expect(rankPages(pages, 'plan', 10, { isRetired }).map((hit) => hit.path)).toEqual([
			'Projects/Garden plan.md',
			'Deprecated/Plan.md'
		]);
	});
});
