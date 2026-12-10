import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/environment';
import { palettePages } from './palette-pages';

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
