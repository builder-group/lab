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

	it('should rank 7,000 titles in a few milliseconds', () => {
		const pages = Array.from({ length: 7000 }, (_, i) => ({
			path: `Area/Page ${String(i)}.md`,
			title: `Weekly review ${String(i)}`
		}));
		const start = performance.now();
		const hits = rankPages(pages, 'week', 60);
		const took = performance.now() - start;
		expect(hits).toHaveLength(60);
		// Generous, so a busy machine doesn't fail it; before titles were ranked alone this took over a second
		expect(took).toBeLessThan(100);
	});
});
