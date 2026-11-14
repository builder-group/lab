import { describe, expect, it } from 'vitest';
import { BUNDLED_PACKS, STARTER_PACK, type TLibraryItem, type TPack } from '@/modules/scene';
import { packTiles } from './pack-tiles';

function item(id: string, role: 'skin' | 'decoration' | 'text'): TLibraryItem {
	return { id, scope: 'pack', path: `/packs/Autumn.marblepack/${id}`, manifest: { $schema: 'marble-asset@1', id, label: id.toUpperCase(), role }, manifestError: null, hasAsset: true, previewUrl: null, packId: 'autumn' };
}

describe('packTiles', () => {
	it('should show each bundled Pack its own skins and decor, and no other Pack’s', () => {
		const seen = new Set<string>();
		for (const pack of BUNDLED_PACKS) {
			const tiles = packTiles(pack);
			expect(tiles.decor.map((tile) => tile.key).sort()).toEqual([...pack.builtInDecor].sort());
			for (const tile of [...tiles.skins, ...tiles.decor]) {
				expect(seen.has(tile.key)).toBe(false);
				seen.add(tile.key);
			}
		}
		expect(packTiles(STARTER_PACK).skins.length).toBeGreaterThan(0);
	});

	it('should leave out the plain skins, which are the thing undressed', () => {
		expect(BUNDLED_PACKS.flatMap((pack) => packTiles(pack).skins).filter((tile) => tile.key.endsWith(':none'))).toEqual([]);
	});

	it('should sort an imported Pack’s items by role', () => {
		const pack: TPack = { ...STARTER_PACK, id: 'autumn', path: '/packs/Autumn.marblepack', name: 'Autumn', builtIn: [], builtInDecor: [], items: [item('leaf', 'decoration'), item('bark', 'skin'), item('serif', 'text')] };
		const tiles = packTiles(pack);
		expect(tiles.skins.map((tile) => tile.label)).toEqual(['BARK']);
		expect(tiles.skins[0]?.itemId).toBe('bark');
		expect(tiles.decor.map((tile) => tile.label)).toEqual(['LEAF']);
		expect(tiles.text.map((tile) => tile.label)).toEqual(['SERIF']);
	});
});
