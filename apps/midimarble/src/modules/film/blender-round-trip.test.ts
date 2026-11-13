import { describe, expect, it } from 'vitest';
import { createMarble, createProject, toDecorKey, toMadeInBlenderKey, type TPiece, type TProject } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import { addDecorCommands, builtInSource, type TLibraryItem } from '@/modules/scene';
import { blenderTarget, copiedNotice, copyLayout, copyManifest, wornSkin } from './blender-round-trip';
import { libraryItemGroup } from './FilmLibraryCx';

function platform(id: string, type = 'platform'): TPiece {
	return { id, type, params: { length: 0.06, thickness: 0.008, depth: 0.03 }, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } };
}

const PACK = { packId: 'autumn', packName: 'Autumn', version: '1' };

function item(id: string, label: string, extra: Partial<NonNullable<TLibraryItem['manifest']>> = {}): TLibraryItem {
	return {
		id,
		scope: 'project',
		path: `/p.marble/assets/${id}`,
		manifest: { $schema: 'marble-asset@1', id, label, role: 'skin', pieceType: 'platform', fittedParams: { length: 0.05 }, properties: [{ name: 'Ribbon Color', type: 'color', default: '#ff0000' }], ...extra },
		manifestError: null,
		hasAsset: true,
		previewUrl: null,
		packId: null
	};
}

/** A Studio project with platforms a and b, the rail r, a marble and a star */
function project(): TProject {
	const base = apply(createProject({ id: 'p', title: 'T' }), [
		{ type: 'updateFilm', film: { theme: { base: 'studio' } } },
		{ type: 'addMarble', marble: createMarble(1, { x: 0, y: 0 }, 'm') },
		...['a', 'b'].map((id) => ({ type: 'addPiece' as const, piece: platform(id) })),
		{ type: 'addPiece', piece: platform('r', 'rail') }
	]);
	return apply(base, addDecorCommands(base, builtInSource('decor:star'), { x: 0, y: 0 }).commands);
}

const bodies = (of: TProject, ...ids: string[]): TPiece[] => of.track.pieces.filter((piece) => ids.includes(piece.id));

describe('Open in Blender', () => {
	it('should open the skin the selected bodies wear, the selected Decor in the scene, or the scene', () => {
		const film = project();
		const star = film.film.decor[0];
		expect(blenderTarget(film, ['a'])).toEqual({ kind: 'skin', bodies: bodies(film, 'a') });
		expect(blenderTarget(film, [toDecorKey(star?.id ?? ''), toMadeInBlenderKey('Tree')])).toEqual({ kind: 'objects', ids: [toDecorKey(star?.id ?? '')], names: ['Tree'] });
		expect(blenderTarget(film, [])).toEqual({ kind: 'scene' });
	});
});

describe('Make a Copy', () => {
	it("should read a theme's skin and a Pack's as Pack skins, the project's own as its own, and mixed skins as none", () => {
		const own = item('gold-copy', 'Gold Copy', { origin: 'copy' });
		const packs = item('leaf', 'Leaf', { pack: PACK });
		const film = apply(project(), [
			{ type: 'setSkin', target: { kind: 'piece', id: 'a' }, skin: { assetId: 'gold-copy' } },
			{ type: 'setSkin', target: { kind: 'piece', id: 'b' }, skin: { assetId: 'leaf' } }
		]);
		expect(wornSkin(project(), [], bodies(project(), 'a'))).toMatchObject({ kind: 'builtIn', skinId: expect.stringMatching(/^platform:/), packName: expect.any(String) });
		expect(wornSkin(film, [own, packs], bodies(film, 'a'))).toMatchObject({ kind: 'project', label: 'Gold Copy' });
		expect(wornSkin(film, [own, packs], bodies(film, 'b'))).toMatchObject({ kind: 'packItem', label: 'Leaf', packName: 'Autumn Pack' });
		expect(wornSkin(film, [own, packs], bodies(film, 'a', 'b'))).toBeNull();
	});

	it("should name the copy '<Skin> Copy', keep a Pack asset's settings without its Pack, and fit a built-in's copy to the body", () => {
		const film = project();
		const leaf = wornSkin(apply(film, [{ type: 'setSkin', target: { kind: 'piece', id: 'a' }, skin: { assetId: 'leaf' } }]), [item('leaf', 'Leaf', { pack: PACK })], bodies(film, 'a'));
		if (leaf == null) throw new Error('no skin');
		const copied = copyManifest(leaf, bodies(film, 'a')[0] as TPiece, ['leaf', 'leaf-copy']);
		expect(copied).toMatchObject({ id: 'leaf-copy-2', label: 'Leaf Copy', origin: 'copy', properties: [{ name: 'Ribbon Color' }], fittedParams: { length: 0.05 } });
		expect(copied.pack).toBeUndefined();
		expect(libraryItemGroup({ ...item('leaf-copy-2', 'Leaf Copy'), manifest: copied }).title).toBe('This Project');

		const builtIn = wornSkin(film, [], bodies(film, 'a'));
		if (builtIn == null || builtIn.kind === 'project') throw new Error('no Pack skin');
		const fitted = copyManifest(builtIn, bodies(film, 'a')[0] as TPiece, [], [{ part: 'MM_REACT_Bar', kind: 'press' }]);
		expect(fitted).toMatchObject({ label: `${builtIn.label} Copy`, role: 'skin', pieceType: 'platform', fittedParams: { length: 0.06, thickness: 0.008, depth: 0.03 }, reactions: [{ part: 'MM_REACT_Bar', kind: 'press' }], origin: 'copy' });
		expect(copiedNotice(builtIn)).toBe(`Made ${builtIn.label} Copy, this project's own skin. ${builtIn.packName} updates no longer reach it.`);
	});

	it('should copy a box from its contact face and a marble from its center, never a skin that bends along its piece', () => {
		const film = project();
		expect(copyLayout(bodies(film, 'a')[0] as TPiece)).toEqual({ layout: 'box', thickness: 0.008 });
		expect(copyLayout(film.marbles[0] as never)).toEqual({ layout: 'sphere', thickness: 0 });
		expect(copyLayout(bodies(film, 'r')[0] as TPiece)).toBeNull();
	});
});
