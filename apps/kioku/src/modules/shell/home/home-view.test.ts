import { describe, expect, it } from 'vitest';
import type { PageCard, WorkspaceGlimpse } from '@/environment';
import { homeRecents, previewPage, type TGlimpseState } from './home-view';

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
	it('should list recent pages across workspaces newest first, keeping the place of one not read yet and leaving out what is gone', () => {
		// Prepare
		const recent = [
			{ workspace: '/a', path: 'One.md', at: 6 },
			{ workspace: '/b', path: 'Two.md', at: 5 },
			{ workspace: '/a', path: 'Gone.md', at: 4 },
			{ workspace: '/c', path: 'Later.md', at: 3 },
			{ workspace: '/d', path: 'Since.md', at: 2 },
			{ workspace: '/b', path: 'Three.md', at: 1 },
			{ workspace: '/e', path: 'Away.md', at: 0 }
		];
		const glimpses: Record<string, TGlimpseState> = {
			'/a': ready([card('One.md')]),
			'/b': ready([card('Two.md'), card('Three.md')]),
			'/c': { status: 'loading' },
			// Shown last time, before Since.md was visited
			'/d': { status: 'ready', glimpse: glimpse([]), isShownLast: true },
			'/e': { status: 'gone' }
		};
		const listed = ['/a', '/b', '/c', '/d', '/e'];
		const shown = (list: ReturnType<typeof homeRecents>): string[] =>
			list.map((r) => `${r.workspace}/${r.card?.path ?? '…'}`);

		// Act
		const all = homeRecents(recent, listed, glimpses, 12);
		const two = homeRecents(recent, listed, glimpses, 2);
		const withoutB = homeRecents(recent, ['/a', '/c'], glimpses, 12);

		// Assert
		expect(shown(all)).toEqual(['/a/One.md', '/b/Two.md', '/c/…', '/d/…', '/b/Three.md']);
		expect(two).toHaveLength(2);
		// A workspace removed from Home takes its pages out of Recent, though its glimpse was read
		expect(shown(withoutB)).toEqual(['/a/One.md', '/c/…']);
	});

	it('should preview the page visited last, else the one edited last', () => {
		expect(previewPage(glimpse([card('Seen.md')], card('Edited.md')))?.path).toBe('Seen.md');
		expect(previewPage(glimpse([], card('Edited.md')))?.path).toBe('Edited.md');
	});
});
