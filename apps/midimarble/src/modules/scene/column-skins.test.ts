import { describe, expect, it } from 'vitest';
import { createProject, type TGroup, type TPiece, type TProject, type TSkin } from '@/modules/project';
import { columnSkins } from './column-skins';

const HITS = ['h1', 'h2', 'h3', 'h4'];

function bar(index: number, skin?: TSkin): TPiece {
	const place = { kind: 'plays', marbleId: 'm', hitId: HITS[index], contactAt: 0.5 };
	return { id: `p${index + 1}`, type: 'platform', params: {}, angle: 0, place, ...(skin != null ? { skin } : {}) } as unknown as TPiece;
}

function zigzag(pieces: TPiece[], kind = 'zigzag', base = 'studio'): TProject {
	const project = createProject();
	const group: TGroup = { id: 'g', name: 'Zigzag', marbleId: 'm', pieceIds: pieces.map((piece) => piece.id), pattern: { kind, hitIds: HITS, width: 0.1, bounce: 0.65 } };
	return { ...project, film: { ...project.film, theme: { base } }, track: { pieces, groups: [group] } };
}

describe('columnSkins function', () => {
	it("should dress a Zigzag's second column in the partner of the theme's skin", () => {
		const skins = columnSkins(zigzag(HITS.map((_, index) => bar(index))));
		expect([...skins]).toEqual([['p2', { assetId: 'platform:chrome-device' }], ['p4', { assetId: 'platform:chrome-device' }]]);
	});

	it('should follow a skin applied to the whole Zigzag, and keep a second column given its own', () => {
		const copper = { assetId: 'platform:copper' };
		expect([...columnSkins(zigzag(HITS.map((_, index) => bar(index, copper)))).keys()]).toEqual(['p2', 'p4']);
		const own = columnSkins(zigzag([bar(0, copper), bar(1, { assetId: 'platform:dark-housing' }), bar(2, copper), bar(3, copper)]));
		expect([...own]).toEqual([['p4', { assetId: 'platform:chrome-device' }]]);
	});

	it('should leave a skin without a partner, other Patterns and other themes alone', () => {
		expect(columnSkins(zigzag(HITS.map((_, index) => bar(index, { assetId: 'platform:dark-housing' }))))).toEqual(new Map());
		expect(columnSkins(zigzag(HITS.map((_, index) => bar(index)), 'staircase'))).toEqual(new Map());
		expect(columnSkins(zigzag(HITS.map((_, index) => bar(index)), 'zigzag', 'neon'))).toEqual(new Map());
	});
});
