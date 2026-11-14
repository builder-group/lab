import { describe, expect, it } from 'vitest';
import { packsOnThisMac, hasPack } from '@/modules/library';
import { BUNDLED_PACKS, bundledPackOf, NOT_ON_THIS_MAC, packOrigin, STARTER_PACK, withBuiltInPacks, type TLibraryItem, type TPack } from './pack-data';
import { decorItem } from './decor-catalog';
import { WALL_KINDS } from './scene-layers';
import { catalogSkins, SKIN_ELEMENTS, themeDefaultSkin } from './skin-catalog';
import { createProject, type TPackTheme, type TProject } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import { createHistory, pushHistory, undoHistory } from '@/modules/project/history';
import { BUILT_IN_THEMES, packThemeCommands, themeCommands } from './project-themes';
import { libraryEntries, libraryItemGroup, packContents } from '@/modules/film';
import { lookNotes, ownLookItemIds, packAdditions, packItemsToOffer, packNameProblem, packThemeWearing, themeAssetIds, withThemeAssets } from './packs';

function item(id: string, role: 'skin' | 'decoration', extra: Partial<TLibraryItem> = {}, pack?: string): TLibraryItem {
	return {
		id,
		scope: 'project',
		path: id,
		manifest: { $schema: 'marble-asset@1', id, label: id, role, ...(pack != null ? { pack: { packId: pack.toLowerCase(), packName: pack, version: '1.0' } } : {}) },
		manifestError: null,
		hasAsset: true,
		previewUrl: null,
		packId: null,
		...extra
	};
}

const theme: TPackTheme = { id: 'cozy', name: 'Cozy', base: 'studio', parts: { platform: { skin: 'gold-bar' }, rail: { skin: 'rail:chrome' } } };

function pack(items: TLibraryItem[], extra: Partial<TPack> = {}): TPack {
	return { id: 'autumn', path: '/p', name: 'Autumn', version: '1.0', description: null, author: null, link: null, pictureUrl: null, themes: [], items, builtInDecor: [], agentNotes: null, referenceUrls: [], ...extra };
}

describe('Packs', () => {
	it('should read a theme\'s library items and leave built-in skins out', () => {
		expect(themeAssetIds(theme)).toEqual(['gold-bar']);
		expect(withThemeAssets(theme, new Map([['gold-bar', 'gold-bar-2']])).parts?.platform?.skin).toBe('gold-bar-2');
	});

	it('should wear a theme as one edit', () => {
		const project = createProject({ title: 'Song' });
		const commands = packThemeCommands(project, theme, { packId: 'christmas', packName: 'Christmas', version: '1.0' });
		expect(commands).toHaveLength(1);
		expect(apply(project, commands).film.theme).toEqual({ base: 'studio', parts: theme.parts, pack: { packId: 'christmas', packName: 'Christmas', version: '1.0', themeId: 'cozy', themeName: 'Cozy' } });
	});

	it('should put the shown look in a Pack as a theme, with the items it wears and the ones asked for', () => {
		const project = createProject({ title: 'Song' });
		const withTheme = { ...project, film: { ...project.film, theme: { base: 'studio', parts: theme.parts } } };
		const [isOk, , added] = packAdditions(withTheme, [item('gold-bar', 'skin'), item('bauble', 'decoration'), item('tree', 'decoration')], { themeName: ' Cozy Film ', assetIds: ['bauble'] });
		expect(isOk).toBe(true);
		expect(added?.assetIds.sort()).toEqual(['bauble', 'gold-bar']);
		const stored = JSON.parse(added?.themes[0]?.json ?? '{}') as TPackTheme;
		expect(stored.name).toBe('Cozy Film');
		expect(stored.id).not.toBe('cozy');
		// A built-in theme goes in as a stored theme on its base
		const [, , plain] = packAdditions(project, [], { themeName: 'Mine' });
		expect((JSON.parse(plain?.themes[0]?.json ?? '{}') as TPackTheme).base).toBe(project.film.theme.base);
		// Items alone add no theme
		expect(packAdditions(project, [item('tree', 'decoration')], { assetIds: ['tree'] })[2]?.themes).toEqual([]);
	});

	it('should refuse an unnamed theme or Pack, a Pack the app comes with, and an item that is not in the project', () => {
		const project = createProject({ title: 'Song' });
		expect(packAdditions(project, [], { themeName: ' ' })[0]).toBe(false);
		expect(packAdditions(project, [], { assetIds: ['gone'] })[0]).toBe(false);
		const text = { ...item('caption', 'decoration'), manifest: { ...item('caption', 'decoration').manifest, role: 'text' } } as TLibraryItem;
		expect(packAdditions(project, [text], { assetIds: ['caption'] })[0]).toBe(false);
		expect(packNameProblem(' ')).not.toBeNull();
		expect(packNameProblem('Studio')).toContain('comes with');
		expect(packNameProblem('My Looks')).toBeNull();
	});

	it("should take the film's own worn skins and placed Decor into a new Pack, never a Pack's copies", () => {
		const project = createProject({ title: 'Song' });
		const dressed: TProject = {
			...project,
			film: {
				...project.film,
				skins: [
					{ target: { kind: 'piece', id: 'p1' }, skin: { assetId: 'gold-copy' } },
					{ target: { kind: 'piece', id: 'p2' }, skin: { assetId: 'autumn-leaf' } }
				],
				decor: [{ id: 'd1', name: 'Lantern', source: 'assets/lantern/asset.blend', position: { x: 0, y: 0 }, scale: 1, rotation: 0 }]
			}
		} as TProject;
		const items = [item('gold-copy', 'skin'), item('autumn-leaf', 'skin', {}, 'Autumn'), item('lantern', 'decoration'), item('unused', 'decoration')];
		expect(ownLookItemIds(dressed, items)).toEqual(['gold-copy', 'lantern']);
	});

	it("should offer an own Pack the film's items it doesn't hold, and keep an item a theme wears", () => {
		const items = [item('zebra', 'decoration'), item('lantern', 'decoration'), item('gold-copy', 'skin'), item('leaf', 'decoration', {}, 'Autumn')];
		const own = pack([item('lantern', 'decoration')], { themes: [theme] });
		expect(packItemsToOffer(items, own, 'decoration').map((entry) => entry.id)).toEqual(['zebra']);
		expect(packItemsToOffer(items, own, 'skin').map((entry) => entry.id)).toEqual(['gold-copy']);
		expect(packThemeWearing(own, 'gold-bar')).toBe('Cozy');
		expect(packThemeWearing(own, 'lantern')).toBeNull();
	});

	it("should start a Pack's AGENTS.md from what the film wears", () => {
		const project = createProject({ title: 'Snow Day' });
		const dressed = { ...project, film: { ...project.film, theme: { base: 'studio', parts: { platform: { skin: 'platform:gift' } } }, image: { exposure: 1.25 } } };
		const notes = lookNotes(dressed);
		expect(notes.startsWith('# Snow Day\n')).toBe(true);
		expect(notes).toContain("on Studio's render");
		expect(notes).toContain('Gift on platforms (`platform:gift`)');
		expect(notes).toContain('**Image:** Exposure +1.25');
		expect(notes).toContain('**Mood:**');
	});

	it('should read Made by Agent for what add_asset adds, Imported for the rest', () => {
		const made = item('a', 'skin');
		const withOrigin = (origin: 'agent' | 'imported' | undefined): TLibraryItem => ({ ...made, manifest: { ...made.manifest, origin } as TLibraryItem['manifest'] });
		expect(libraryItemGroup(withOrigin('agent')).title).toBe('Made by Agent');
		expect(libraryItemGroup(withOrigin(undefined)).title).toBe('Imported');
	});

	it('should say where an item comes from and what a Pack holds', () => {
		expect(packOrigin('Christmas')).toBe('Christmas Pack');
		expect(packOrigin('Starter Pack')).toBe('Starter Pack');
		expect(packOrigin('Starter')).toBe('Starter');
		// An imported Pack this Mac doesn't have says so; one the app comes with never does
		expect(libraryItemGroup(item('a', 'skin', {}, 'Autumn')).title).toBe(`Autumn Pack · ${NOT_ON_THIS_MAC}`);
		expect(libraryItemGroup(item('a', 'skin', {}, 'Christmas')).title).toBe('Christmas Pack');
		packsOnThisMac.set(withBuiltInPacks([pack([])]));
		expect(libraryItemGroup(item('a', 'skin', {}, 'Autumn')).title).toBe('Autumn Pack');
		packsOnThisMac.set(withBuiltInPacks([]));
		expect(packContents(pack([item('a', 'skin'), item('b', 'decoration')], { themes: [theme], builtInDecor: ['decor:star'] }))).toBe('1 theme, 1 skin, 2 decor items');
		expect(packContents(pack([]))).toBe('Nothing yet');
	});

	it('should list a Pack\'s item until the project holds the Pack\'s copy', () => {
		const inPack = item('a', 'decoration', { scope: 'pack', packId: 'autumn' }, 'Autumn');
		expect(libraryEntries([], [pack([inPack])])).toEqual([inPack]);
		const copy = item('a-2', 'decoration', {}, 'Autumn');
		copy.manifest = { ...(copy.manifest as NonNullable<TLibraryItem['manifest']>), label: 'a' };
		expect(libraryEntries([copy], [pack([inPack])]).map((entry) => entry.id)).toEqual(['a-2']);
	});

	it('should hold every offered skin in one bundled Pack, the walls, Pegboard and Particles in the Starter Pack, and never lose it', () => {
		const offered = SKIN_ELEMENTS.flatMap((element) => catalogSkins(element).map((skin) => skin.id));
		const held = BUNDLED_PACKS.flatMap((item) => (item.builtIn ?? []).filter((entry) => entry.kind === 'skin' && !entry.source.startsWith('wall:')).map((entry) => entry.source));
		expect([...held].sort()).toEqual([...offered].sort());
		expect(new Set(held).size).toBe(held.length);
		const themes = (id: string): string[] => (BUNDLED_PACKS.find((item) => item.id === id)?.builtIn ?? []).filter((entry) => entry.kind === 'theme').map((entry) => entry.label);
		expect([themes('starter'), themes('studio'), themes('neon'), themes('christmas')]).toEqual([['Pegboard'], ['Studio'], ['Neon'], []]);
		const walls = (STARTER_PACK.builtIn ?? []).filter((entry) => entry.source.startsWith('wall:'));
		expect(walls.map((entry) => entry.source.slice(5)).sort()).toEqual(WALL_KINDS.map((item) => item.kind).sort());
		expect(STARTER_PACK.builtInDecor).toContain('decor:snowfall');
		expect(STARTER_PACK.builtInDecor.every((source) => decorItem(source) != null)).toBe(true);
		expect(packContents(STARTER_PACK)).toBe(`1 theme, ${(STARTER_PACK.builtIn ?? []).length - 1} skins, 6 decor items`);
		// Starter first, then by name, whatever an older version left on disk under a built-in ID
		expect(withBuiltInPacks([{ ...pack([]), id: 'studio' }, pack([])]).map((item) => item.id)).toEqual(['starter', 'autumn', 'christmas', 'neon', 'studio']);
		expect(hasPack('starter') && hasPack('neon') && hasPack('christmas')).toBe(true);
	});

	it('should dress each built-in theme with skins of its own Pack or the Starter Pack', () => {
		for (const { id } of BUILT_IN_THEMES) {
			const packId = bundledPackOf(`theme:${id}`)?.packId;
			for (const element of SKIN_ELEMENTS) {
				const skin = bundledPackOf(themeDefaultSkin(id, element));
				// The contrast marble is every theme's own, in no Pack
				if (skin != null) expect([packId, 'starter']).toContain(skin.packId);
			}
		}
	});

	it('should always have the Packs the app comes with', () => {
		expect(packsOnThisMac.get().map((item) => item.id)).toEqual(['starter', 'christmas', 'neon', 'studio']);
	});

	describe('changing theme with changes on the look', () => {
		const origin = { packId: 'christmas', packName: 'Christmas', version: '1.0' };
		const lights = { key: { strength: 3 }, added: [{ id: 'fill', name: 'Fill', color: '#ffffff', strength: 1, side: 0.2, height: 0.3 }] };
		const wall = { color: '#112233', labelColor: '#445566' };

		function edited(worn: 'pack' | 'builtIn'): TProject {
			const start = worn === 'pack' ? apply(createProject(), packThemeCommands(createProject(), theme, origin)) : createProject();
			return apply(start, [{ type: 'updateFilm', film: { wall, lights } }]);
		}

		// One rule for every theme (owner, 8 Nov): a Pack theme no longer replaces the changes made on the Wall and Lights
		it.each([
			['a Pack theme for a built-in one', 'pack', (project: TProject) => themeCommands(project, 'neon')],
			['a Pack theme for another', 'pack', (project: TProject) => packThemeCommands(project, { ...theme, id: 'other', name: 'Other' }, origin)],
			['a built-in theme for a Pack one', 'builtIn', (project: TProject) => packThemeCommands(project, theme, origin)]
		] as const)('should keep Wall and Lights changes going from %s, and one Undo should give the old theme back', (_name, worn, commands) => {
			// Prepare
			const before = edited(worn);

			// Act
			const after = pushHistory(createHistory(before), apply(before, commands(before)));
			const undone = undoHistory(after);

			// Assert
			expect(after.present.film.lights).toEqual(lights);
			expect(after.present.film.wall).toEqual(wall);
			expect(undone.past).toHaveLength(0);
			expect(undone.present.film).toEqual(before.film);
		});

		it('should keep Wall and Lights between built-in themes', () => {
			// Prepare
			const before = edited('builtIn');

			// Act
			const after = apply(before, themeCommands(before, 'neon'));

			// Assert
			expect(after.film.wall).toEqual(wall);
			expect(after.film.lights).toEqual(lights);
		});
	});
});
