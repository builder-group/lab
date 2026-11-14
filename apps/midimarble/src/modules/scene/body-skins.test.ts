import { describe, expect, it } from 'vitest';
import { createMarble, createProject, type TDecor, type TMarble, type TPiece, type TProject } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import type { TSimulationResult } from '@/modules/simulation';
import { skinOf } from './body-skins';
import { decorWallPose, followCommands } from './decor';
import { bodyLook, sameSkinBodies } from './project-themes';

function platform(id: string, type = 'platform'): TPiece {
	return { id, type, params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } };
}

/** A Studio project: platforms a, b and c and the rail r in Group g, platform d alone, and one marble */
function project(): TProject {
	const base = createProject({ id: 'p', title: 'T' });
	return apply(base, [
		{ type: 'updateFilm', film: { theme: { base: 'studio' } } },
		{ type: 'addMarble', marble: createMarble(1, { x: 0, y: 0 }, 'm') },
		...['a', 'b', 'c', 'd'].map((id) => ({ type: 'addPiece' as const, piece: platform(id) })),
		{ type: 'addPiece', piece: platform('r', 'rail') },
		{ type: 'addGroup', group: { id: 'g', name: 'Zigzag', pieceIds: ['a', 'b', 'c', 'r'] } }
	]);
}

const piece = (of: TProject, id: string): TPiece => of.track.pieces.find((item) => item.id === id) as TPiece;

describe('what a body wears', () => {
	it("should resolve a body's own skin over its Group's over the theme's", () => {
		const dressed = apply(project(), [
			{ type: 'setSkin', target: { kind: 'group', id: 'g' }, skin: { assetId: 'platform:copper', onHit: 'glow' } },
			{ type: 'setSkin', target: { kind: 'piece', id: 'a' }, skin: { assetId: 'platform:silver' } },
			{ type: 'setSkin', target: { kind: 'piece', id: 'b' }, skin: { colorSource: 'note' } }
		]);
		// Its own skin replaces the Group's whole, as it is another skin
		expect(skinOf(dressed, piece(dressed, 'a'))).toEqual({ assetId: 'platform:silver' });
		// Its own settings lie over the Group's skin
		expect(skinOf(dressed, piece(dressed, 'b'))).toEqual({ assetId: 'platform:copper', onHit: 'glow', colorSource: 'note' });
		expect(skinOf(dressed, piece(dressed, 'c'))).toEqual({ assetId: 'platform:copper', onHit: 'glow' });
		// A platform skin given the Group leaves its Rail in the theme's, and a piece outside it too
		expect(bodyLook(dressed, piece(dressed, 'r')).isThemeSkin).toBe(true);
		expect(skinOf(dressed, piece(dressed, 'd'))).toBeUndefined();
		expect(bodyLook(dressed, piece(dressed, 'd')).skin).toBe(bodyLook(project(), piece(project(), 'd')).skin);
	});

	it('should select every body showing the same skin, from its own, its Group or its theme', () => {
		const dressed = apply(project(), [
			{ type: 'setSkin', target: { kind: 'group', id: 'g' }, skin: { assetId: 'platform:copper' } },
			{ type: 'setSkin', target: { kind: 'piece', id: 'd' }, skin: { assetId: 'platform:copper' } },
			{ type: 'setSkin', target: { kind: 'piece', id: 'a' }, skin: { assetId: 'platform:silver' } }
		]);
		expect(sameSkinBodies(dressed, piece(dressed, 'b')).map((body) => body.id)).toEqual(['b', 'c', 'd']);
		expect(sameSkinBodies(dressed, piece(dressed, 'a')).map((body) => body.id)).toEqual(['a']);
		// Marbles wear the theme's marble, so they match each other and no piece
		expect(sameSkinBodies(dressed, dressed.marbles[0] as TMarble).map((body) => body.id)).toEqual(dressed.marbles.map((marble) => marble.id));
	});
});

describe('Decor following a body', () => {
	const result = (angle: number, marbleAt: { x: number; y: number }): TSimulationResult =>
		({
			pieces: [{ pieceId: 'd', type: 'platform', position: { x: 0.2, y: 0.1 }, angle }],
			marbles: [{ marbleId: 'm', samples: [{ time: 0, position: marbleAt, velocity: { x: 0, y: 0 }, angle: 0, spin: 0 }, { time: 1, position: { x: marbleAt.x + 1, y: marbleAt.y }, velocity: { x: 1, y: 0 }, angle: 3, spin: 0 }] }]
		}) as unknown as TSimulationResult;
	const star = { id: 's', name: 'Star', source: 'decor:star', position: { x: 0.25, y: 0.1 }, scale: 1, rotation: 0 };

	it('should keep its spot on the wall when it starts following, and then move and turn with its piece', () => {
		const base = apply(project(), [{ type: 'updateFilm', film: { decor: [star] } }]);
		const following = apply(base, followCommands(base, result(0, { x: 0, y: 0 }), 0, ['s'], { kind: 'piece', id: 'd' }));
		const decor = following.film.decor[0] as TDecor;
		expect(decor.follows).toEqual({ kind: 'piece', id: 'd' });
		expect(decor.position).toEqual({ x: 0.05, y: 0 });
		expect(decorWallPose(decor, result(0, { x: 0, y: 0 }), 0)?.position).toEqual({ x: 0.25, y: 0.1 });
		// The piece turned a quarter: the offset turns with it
		const turned = decorWallPose(decor, result(Math.PI / 2, { x: 0, y: 0 }), 0);
		expect(turned?.position.x).toBeCloseTo(0.2);
		expect(turned?.position.y).toBeCloseTo(0.15);
		expect(turned?.rotation).toBeCloseTo(Math.PI / 2);
	});

	it('should move with a marble without rolling, and stand still on the wall again when it stops following', () => {
		const onMarble = { ...star, follows: { kind: 'marble' as const, id: 'm' }, position: { x: 0, y: 0.03 } };
		const run = result(0, { x: 0.5, y: 0 });
		expect(decorWallPose(onMarble, run, 0)?.position).toEqual({ x: 0.5, y: 0.03 });
		expect(decorWallPose(onMarble, run, 0)?.rotation).toBe(0);
		const base = apply(project(), [{ type: 'updateFilm', film: { decor: [onMarble] } }]);
		const freed = apply(base, followCommands(base, run, 0, ['s'], null)).film.decor[0] as TDecor;
		expect(freed.follows).toBeUndefined();
		expect(freed.position).toEqual({ x: 0.5, y: 0.03 });
		// Following the camera it has no spot on the wall
		expect(decorWallPose({ ...star, follows: { kind: 'camera' } }, run, 0)).toBeNull();
	});
});
