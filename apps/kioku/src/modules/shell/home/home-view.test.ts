import { describe, expect, it } from 'vitest';
import type { PageCard, WorkspaceGlimpse } from '@/environment';
import { areRecentsRead, homeRecents, previewPage, type TGlimpseState } from './home-view';

function card(path: string): PageCard {
	return { path, isDatabase: false, title: path, icon: null, crumbs: [], edited: 1 };
}

function glimpse(pages: PageCard[], latest: PageCard | null = null): WorkspaceGlimpse {
	return { name: 'Notes', edited: 1, pages, latest };
}

function ready(pages: PageCard[]): TGlimpseState {
	return { status: 'ready', glimpse: glimpse(pages) };
}

describe('Home', () => {
	it('should hold Recently visited until every listed workspace with a recent page is read, a gone one too', () => {
		// Prepare
		const recent = [
			{ workspace: '/a', path: 'One.md', at: 2 },
			{ workspace: '/b', path: 'Two.md', at: 1 },
			{ workspace: '/removed', path: 'Old.md', at: 0 }
		];
		const listed = ['/a', '/b'];

		// Act
		const reading = areRecentsRead(recent, listed, { '/a': ready([card('One.md')]) });
		const read = areRecentsRead(recent, listed, {
			'/a': ready([card('One.md')]),
			'/b': { status: 'gone' }
		});

		// Assert
		expect(reading).toBe(false);
		expect(read).toBe(true);
	});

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
});
