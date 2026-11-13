import { isPackAdded as isAddedOnThisMac } from '@/modules/library';
import { marbleColors, type TPackOrigin, type TProject, type TWallKind, type TWallSkin } from '@/modules/project';
import { appliedColors, themeMarble, resolveTheme, skinnedOf, type TResolvedTheme, type TSkinned, wallLayer, WALL_KINDS, catalogSkin, catalogSkins, type TSkinElement, STARTER_ORIGIN, STARTER_PACK, STARTER_PACK_ID, packOrigin, BUNDLED_PACKS } from '@/modules/scene';

// What a selection's picker offers, as tiles: the theme's choice first, then the skins of the added Packs under a quiet
// heading per Pack, Starter first, like Figma's pickers grouped by library, and which one the selection wears. A mixed
// selection rings none.

/** A heading of a picker or of Insert: the Pack its tiles come from, or where they come from otherwise */
export interface TTileGroup {
	key: string;
	/** "Starter", "Studio Pack", "Neon Pack · Not Added", "Made by Agent" */
	title: string;
	/** Starter, then added Packs by name, then Packs this Mac doesn't have, then the rest */
	rank: number;
	/** A Pack this Mac doesn't have, which the heading offers to add */
	missing?: TPackOrigin;
	/** That Pack ships with the app, so one click adds it */
	isBundled?: boolean;
}

export type TIsPackAdded = (packId: string) => boolean;

/** The heading of what comes from `pack`, or of what has no Pack, by its origin line */
export function packGroup(pack: TPackOrigin | null | undefined, origin: string, isPackAdded: TIsPackAdded = isAddedOnThisMac): TTileGroup {
	if (pack == null) return { key: `origin:${origin}`, title: origin, rank: 3 };
	if (pack.packId === STARTER_PACK_ID) return { key: `pack:${STARTER_PACK_ID}`, title: packOrigin(STARTER_PACK.name), rank: 0 };
	if (isPackAdded(pack.packId)) return { key: `pack:${pack.packId}`, title: packOrigin(pack.packName), rank: 1 };
	return { key: `pack:${pack.packId}`, title: `${packOrigin(pack.packName)} · Not Added`, rank: 2, missing: pack, isBundled: BUNDLED_PACKS.some((item) => item.id === pack.packId) };
}

/** Items in their groups' order, each group once in the order it ranks, items as they came within it */
export function grouped<GItem>(items: readonly GItem[], groupOf: (item: GItem) => TTileGroup): { group: TTileGroup; items: GItem[] }[] {
	const groups = new Map<string, { group: TTileGroup; items: GItem[] }>();
	for (const item of items) {
		const group = groupOf(item);
		const entry = groups.get(group.key) ?? { group, items: [] };
		entry.items.push(item);
		groups.set(group.key, entry);
	}
	return [...groups.values()].sort((a, b) => a.group.rank - b.group.rank || (a.group.rank === 0 ? 0 : a.group.title.localeCompare(b.group.title)));
}

/** The tile that gives a selection back to its theme */
export const THEME_DEFAULT_TILE = 'theme-default';

export interface TLookTile {
	id: string;
	label: string;
	/** Quiet second line; empty where the heading says where it comes from */
	detail: string;
	/** The heading it sits under; none for the theme's own tile, which comes first */
	group: TTileGroup | null;
	/** The skin's own name, which the theme's tile shows after "Theme: " */
	skinLabel?: string;
	previewUrl: string | null;
	isCurrent: boolean;
}

/**
 * The theme's skin, such as "Theme: Gold Plate", then every other built-in skin of the element from the added Packs, a
 * hidden one or one of a Pack this Mac doesn't have only while `usedSkins` names it. Choosing the theme's own skin follows
 * the theme (`builtInSkinCommands`), so it has no second tile. The first tile gives the selection back to its theme,
 * properties too.
 */
export function skinTiles(film: Parameters<typeof appliedColors>[0], element: TSkinElement, pieces: readonly TSkinned[], usedSkins: ReadonlySet<string> = new Set(), isPackAdded: TIsPackAdded = isAddedOnThisMac): TLookTile[] {
	const theme = resolveTheme(film);
	const part = theme.parts[element].skin;
	const owns = pieces.map((piece) => {
		const assetId = piece.skin?.assetId;
		return assetId != null ? assetId : null;
	});
	const shown = themeSkinShown(film, theme, element, pieces[0]);
	const hasPieces = pieces.length > 0;
	return [
		{ id: THEME_DEFAULT_TILE, label: themeTileLabel(shown?.label), ...(shown != null ? { skinLabel: shown.label } : {}), detail: '', group: null, previewUrl: shown?.previewUrl ?? null, isCurrent: hasPieces && owns.every((own) => own == null || own === part) },
		...grouped(
			catalogSkins(element, usedSkins).filter((skin) => skin.id !== part && (skin.pack == null || skin.pack.packId === STARTER_PACK_ID || isPackAdded(skin.pack.packId) || usedSkins.has(skin.id))),
			(skin) => packGroup(skin.pack, skin.origin, isPackAdded)
		).flatMap(({ group, items }) => items.map((skin) => ({ id: skin.id, label: skin.label, detail: '', group, previewUrl: skin.previewUrl, isCurrent: hasPieces && owns.every((own) => own === skin.id) })))
	];
}

function themeTileLabel(skin: string | undefined): string {
	return skin != null ? `Theme: ${skin}` : 'Theme';
}

/** Every skin the project wears or its theme names, which keeps a hidden skin on the tiles */
export function usedSkinIds(project: Pick<TProject, 'track' | 'marbles' | 'film'>): ReadonlySet<string> {
	const worn = skinnedOf(project).flatMap((piece) => piece.skin?.assetId ?? []);
	const named = Object.values(project.film.theme.parts ?? {}).flatMap((part) => part.skin ?? []);
	return new Set([...worn, ...named]);
}

/** The skin the theme dresses an piece with; a theme's contrast marble is Pearl or Deep by what stands apart from the wall */
function themeSkinShown(film: Parameters<typeof appliedColors>[0], theme: TResolvedTheme, element: TSkinElement, piece: TSkinned | undefined): ReturnType<typeof catalogSkin> {
	const part = theme.parts[element].skin;
	if (part !== 'marble:contrast') return catalogSkin(part);
	return catalogSkin(`marble:${themeMarble(theme.base, piece == null ? '#d0d4dc' : (piece.labelColor ?? marbleColors[0] ?? '#d0d4dc'), appliedColors(film)).tone}`);
}

/** A wall tile: `kind` null follows the theme. The walls have no rendered previews, so the tile draws its kind */
export interface TWallTile extends TLookTile {
	kind: TWallSkin | null;
	shownKind: TWallSkin;
}

export function wallTiles(film: Parameters<typeof wallLayer>[0]): TWallTile[] {
	const wall = wallLayer(film);
	const themeKind = wall.theme.kind;
	// Every wall skin is the Starter Pack's
	const group = packGroup({ packId: STARTER_PACK_ID, packName: STARTER_ORIGIN, version: STARTER_PACK.version }, STARTER_ORIGIN);
	return [
		{ id: THEME_DEFAULT_TILE, kind: null, shownKind: themeKind, label: themeTileLabel(wallKindLabel(themeKind)), skinLabel: wallKindLabel(themeKind), detail: '', group: null, previewUrl: null, isCurrent: wall.own.kind == null || wall.own.kind === themeKind },
		{ id: 'none', kind: 'none', shownKind: 'none', label: 'None', detail: '', group, previewUrl: null, isCurrent: wall.own.kind === 'none' },
		...WALL_KINDS.filter((item) => item.kind !== themeKind).map((item) => ({ id: item.kind, kind: item.kind, shownKind: item.kind, label: item.label, detail: '', group, previewUrl: null, isCurrent: wall.own.kind === item.kind }))
	];
}

function wallKindLabel(kind: TWallKind): string {
	return WALL_KINDS.find((item) => item.kind === kind)?.label ?? kind.charAt(0).toUpperCase() + kind.slice(1);
}

/** A wall skin's name as its tile reads it */
export function wallSkinLabel(kind: TWallSkin): string {
	return kind === 'none' ? 'None' : wallKindLabel(kind);
}

/** A picker's choices are searched from this many on */
const TILE_SEARCH_FROM = 13;

export function showsTileSearch(tiles: readonly unknown[]): boolean {
	return tiles.length >= TILE_SEARCH_FROM;
}

/** The tiles whose name, origin or heading holds every typed word */
export function filterTiles<GTile extends { label: string; detail?: string; group?: TTileGroup | null }>(tiles: readonly GTile[], query: string): readonly GTile[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return tiles;
	return tiles.filter((tile) => {
		const text = `${tile.label} ${tile.detail ?? ''} ${tile.group?.title ?? ''}`.toLowerCase();
		return words.every((word) => text.includes(word));
	});
}
