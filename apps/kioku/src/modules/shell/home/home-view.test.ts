import { describe, expect, it } from 'vitest';
import type { PageCard, WorkspaceGlimpse } from '@/environment';
import { homeRecents, previewPage, shortPath, type TGlimpseState } from './home-view';

function card(path: string): PageCard {
	return { path, isDatabase: false, title: path, icon: null, crumbs: [], edited: 1, lines: [] };
}

function glimpse(pages: PageCard[], latest: PageCard | null = null): WorkspaceGlimpse {
	return { name: 'Notes', edited: 1, pages, latest };
}

function ready(pages: PageCard[]): TGlimpseState {
	return { status: 'ready', glimpse: glimpse(pages) };
}

describe('Home', () => {
	it('should list recent pages across workspaces newest first, leaving out what is gone or not read yet', () => {
		// Prepare
		const recent = [
			{ workspace: '/a', path: 'One.md', at: 5 },
			{ workspace: '/b', path: 'Two.md', at: 4 },
			{ workspace: '/a', path: 'Gone.md', at: 3 },
			{ workspace: '/c', path: 'Later.md', at: 2 },
			{ workspace: '/b', path: 'Three.md', at: 1 }
		];
		const glimpses = {
			'/a': ready([card('One.md')]),
			'/b': ready([card('Two.md'), card('Three.md')]),
			'/c': { status: 'loading' } as const
		};
		const listed = ['/a', '/b', '/c'];

		// Act
		const all = homeRecents(recent, listed, glimpses, 12);
		const two = homeRecents(recent, listed, glimpses, 2);
		const withoutB = homeRecents(recent, ['/a', '/c'], glimpses, 12);

		// Assert
		expect(all.map((r) => `${r.workspace}/${r.card.path}`)).toEqual([
			'/a/One.md',
			'/b/Two.md',
			'/b/Three.md'
		]);
		expect(two).toHaveLength(2);
		// A workspace removed from Home takes its pages out of Recent, though its glimpse was read
		expect(withoutB.map((r) => `${r.workspace}/${r.card.path}`)).toEqual(['/a/One.md']);
	});

	it('should preview the page visited last, else the one edited last', () => {
		expect(previewPage(glimpse([card('Seen.md')], card('Edited.md')))?.path).toBe('Seen.md');
		expect(previewPage(glimpse([], card('Edited.md')))?.path).toBe('Edited.md');
	});

	it('should shorten a path in the home folder to ~, and a long one in the middle as Finder does', () => {
		expect(shortPath('/Users/sam/Documents/Notes')).toBe('~/Documents/Notes');
		expect(shortPath('/Volumes/Disk/Notes')).toBe('/Volumes/Disk/Notes');
		expect(shortPath('/private/var/folders/m2/znwy9pqs02xb/T/kioku-e2e-xofIEG')).toBe(
			'/private/…/T/kioku-e2e-xofIEG'
		);
		expect(
			shortPath('~/Library/Application Support/Kioku/Kioku Tour'.replace('~', '/Users/sam'))
		).toBe('~/…/Kioku/Kioku Tour');
		// A last folder too long to keep whole keeps its start and end
		const long = shortPath(`/Users/sam/${'a'.repeat(20)}${'b'.repeat(20)}`);
		expect(long).toHaveLength(34);
		expect(long).toMatch(/^~\/…\/a+…b+$/);
	});
});
