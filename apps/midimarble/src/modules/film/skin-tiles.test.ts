import { describe, expect, it } from 'vitest';
import { createMarble, createProject, type TPiece, type TProject, type TSkin } from '@/modules/project';
import { catalogSkins } from '@/modules/scene';
import { isPackAdded } from '@/modules/library';
import { filterTiles, showsTileSearch, skinTiles, THEME_DEFAULT_TILE, usedSkinIds, wallTiles } from './skin-tiles';

function platform(id: string): TPiece {
	return { id, type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } };
}

function studioProject(): TProject {
	const project = createProject({ id: 'p', title: 'T' });
	project.film.theme = { base: 'studio' };
	return project;
}

/** A Studio project with one platform wearing this skin */
function wearing(assetId: string): TProject {
	const project = studioProject();
	project.track.pieces.push(platform('a'));
	project.film.skins.push({ target: { kind: 'piece', id: 'a' }, skin: { assetId } });
	return project;
}

const wornSkins = (assetIds: readonly (string | undefined)[]): (TSkin | undefined)[] => assetIds.map((assetId) => (assetId != null ? { assetId } : undefined));

describe('skinTiles function', () => {
	it('should list the skin of the theme first, by name, then the other skins with previews', () => {
		const tiles = skinTiles(studioProject().film, 'platform', [undefined], platform('a'));
		// The Skin row reads the skin's own name, "Gold · From Studio", as the Wall's does (owner, 9 Nov)
		expect(tiles[0]).toMatchObject({ id: THEME_DEFAULT_TILE, label: 'Theme: Gold', skinLabel: 'Gold', isCurrent: true });
		expect(tiles[0]?.previewUrl).toBe('/skins/platform-gold.png');
		expect(tiles.some((tile) => tile.id === 'platform:gold')).toBe(false);
		// The skins of the Packs this Mac has, Starter and Studio on a fresh one
		expect(tiles.length).toBe(catalogSkins('platform').filter((skin) => skin.pack == null || isPackAdded(skin.pack.packId)).length);
		expect(tiles.every((tile) => tile.previewUrl != null)).toBe(true);
	});

	it('should ring the skin the selection wears, and nothing for a mixed selection', () => {
		const film = studioProject().film;
		const current = (assetIds: (string | undefined)[]): string[] => skinTiles(film, 'platform', wornSkins(assetIds), undefined).filter((tile) => tile.isCurrent).map((tile) => tile.id);
		expect(current(['platform:copper'])).toEqual(['platform:copper']);
		expect(current(['platform:copper', 'platform:copper'])).toEqual(['platform:copper']);
		expect(current(['platform:copper', 'platform:silver'])).toEqual([]);
		expect(current(['platform:copper', undefined])).toEqual([]);
		// A skin pinned to what the theme already wears reads as the theme's
		expect(current(['platform:gold'])).toEqual([THEME_DEFAULT_TILE]);
		// A library skin is none of the built-in tiles
		expect(current(['asset-1'])).toEqual([]);
	});

	it("should picture a theme's contrast marble as the skin it resolves to", () => {
		const marble = { ...createMarble(0, { x: 0, y: 0 }, 'm'), labelColor: '#e0533d' };
		const [first] = skinTiles(studioProject().film, 'marble', [undefined], marble);
		expect(first?.id).toBe(THEME_DEFAULT_TILE);
		expect(first?.previewUrl).not.toBeNull();
	});
});

describe('wallTiles function', () => {
	it('should follow the theme until the project chooses another wall', () => {
		const project = studioProject();
		const tiles = wallTiles(project.film);
		expect(tiles[0]).toMatchObject({ id: THEME_DEFAULT_TILE, kind: null, isCurrent: true });
		expect(tiles.filter((tile) => tile.kind === tiles[0]?.shownKind)).toEqual([]);
		const chosen = wallTiles({ ...project.film, wall: { kind: 'grid' } });
		expect(chosen.filter((tile) => tile.isCurrent).map((tile) => tile.id)).toEqual(['grid']);
	});
});

describe('hidden skins', () => {
	it('should stay off the tiles until the project uses them, and show their origin then', () => {
		const labels = (skins?: ReadonlySet<string>): string[] => skinTiles(studioProject().film, 'platform', [], undefined, skins).map((tile) => tile.label);
		expect(labels()).toEqual(['Theme: Gold', 'None', 'Wood Plate', 'Pegboard', 'Copper', 'Silver', 'Gold Plate', 'Copper Plate', 'Chrome Device', 'Dark Housing']);
		const used = usedSkinIds(wearing('platform:knob'));
		expect(labels(used)).toContain('Knob');
		expect(skinTiles(studioProject().film, 'platform', [], undefined, used).find((tile) => tile.label === 'Knob')?.group?.title).toBe('Brass Sections');
	});

	it('should count what the theme names as used', () => {
		const project = studioProject();
		const used = usedSkinIds({ ...project, film: { ...project.film, theme: { base: 'studio', parts: { rail: { skin: 'rail:candy' } } } } });
		expect(used.has('rail:candy')).toBe(true);
	});

	it('should offer Glass, Metal and Deep Glass for marbles on a fresh Mac, with the theme\'s first: Deep Glass on Studio', () => {
		expect(skinTiles(studioProject().film, 'marble', [], undefined).map((tile) => tile.label)).toEqual(['Theme: Deep Glass', 'None', 'Glass', 'Metal', 'Deep Glass']);
	});
});

describe('Pack headings', () => {
	const headings = (tiles: ReturnType<typeof skinTiles>): (string | undefined)[] => [...new Set(tiles.map((tile) => tile.group?.title))];

	it('should head the skins by Pack, Starter first, then the added Packs by name', () => {
		const tiles = skinTiles(studioProject().film, 'rail', [], undefined, new Set(), (packId) => packId === 'studio' || packId === 'neon');
		expect(headings(tiles)).toEqual([undefined, 'Starter', 'Neon Pack']);
		expect(tiles.map((tile) => tile.label)).toEqual(['Theme: Chrome Rail', 'None', 'Silver Rail', 'Wood Rail', 'Glow Rail']);
		expect(tiles.every((tile) => tile.detail === '')).toBe(true);
	});

	it('should keep a skin of a Pack this Mac doesn\'t have while the project wears it, under a heading that offers Add', () => {
		const used = usedSkinIds(wearing('platform:neon'));
		const neon = skinTiles(studioProject().film, 'platform', [], undefined, used).find((tile) => tile.id === 'platform:neon');
		expect(neon?.group).toMatchObject({ title: 'Neon Pack · Not Added', isBundled: true, missing: { packId: 'neon' } });
		// Without the Studio Pack, its theme's skin still shows first, and its other skins only while worn
		const withoutStudio = skinTiles(studioProject().film, 'platform', [], undefined, new Set(['platform:copper']), () => false);
		expect(withoutStudio.map((tile) => tile.label)).toEqual(['Theme: Gold', 'None', 'Wood Plate', 'Pegboard', 'Copper']);
		expect(headings(withoutStudio)).toEqual([undefined, 'Starter', 'Studio Pack · Not Added']);
	});

	it("should hold Gift, Candy Rail and Green Glass in the Christmas Pack: under its heading once added, else only while worn", () => {
		const withChristmas = (packId: string): boolean => packId === 'studio' || packId === 'christmas';
		const gift = (tiles: ReturnType<typeof skinTiles>) => tiles.find((tile) => tile.id === 'platform:gift');
		expect(gift(skinTiles(studioProject().film, 'platform', [], undefined, new Set(), withChristmas))?.group?.title).toBe('Christmas Pack');
		expect(skinTiles(studioProject().film, 'rail', [], undefined, new Set(), withChristmas).find((tile) => tile.id === 'rail:candy')?.group?.title).toBe('Christmas Pack');
		expect(skinTiles(studioProject().film, 'marble', [], undefined, new Set(), withChristmas).find((tile) => tile.id === 'marble:glass-green')?.group?.title).toBe('Christmas Pack');
		expect(gift(skinTiles(studioProject().film, 'platform', [], undefined, new Set(), (packId) => packId === 'studio'))).toBeUndefined();
		const worn = usedSkinIds(wearing('platform:gift'));
		expect(gift(skinTiles(studioProject().film, 'platform', [], undefined, worn, (packId) => packId === 'studio'))?.group).toMatchObject({ title: 'Christmas Pack · Not Added', isBundled: true });
	});
});

describe('filterTiles function', () => {
	const tiles = [{ label: 'Theme: Gold', detail: '' }, { label: 'Copper', detail: 'Starter' }, { label: 'Gift', detail: 'Christmas Pack' }];

	it('should keep every tile without a query and match the name or the origin by each word', () => {
		expect(filterTiles(tiles, ' ')).toHaveLength(3);
		expect(filterTiles(tiles, 'cop').map((tile) => tile.label)).toEqual(['Copper']);
		expect(filterTiles(tiles, 'christmas gi').map((tile) => tile.label)).toEqual(['Gift']);
		expect(filterTiles(tiles, 'nope')).toEqual([]);
		expect(filterTiles([{ label: 'Gold', group: { key: 'pack:studio', title: 'Studio Pack', rank: 1 } }], 'studio gold')).toHaveLength(1);
	});

	it('should offer search only past about 12 items', () => {
		expect(showsTileSearch(Array.from({ length: 12 }))).toBe(false);
		expect(showsTileSearch(Array.from({ length: 13 }))).toBe(true);
	});
});
