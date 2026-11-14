import { Err, Ok, type TResult } from 'tuple-result';
import { toItemId } from './asset-manifest';
import { isBundledPack, type TLibraryItem, type TPack } from './pack-data';
import { type TPackTheme, type TProject } from '@/modules/project';
import { currentLookTheme, resolveTheme } from './project-themes';
import { catalogSkin } from './skin-catalog';
import { decorItem } from './decor-catalog';

// Packs: a `.marblepack` folder with themes, skins and decor. These are the parts that need no host: what a theme needs
// from the library, and what goes into a Pack of this Mac's own.

/** The library items a theme uses, its skins by item ID. A built-in skin's ID has a colon, an item's never. */
export function themeAssetIds(theme: TPackTheme): string[] {
	const skins = Object.values(theme.parts ?? {}).flatMap((part) => (part.skin != null && !part.skin.includes(':') ? [part.skin] : []));
	return [...new Set(skins)];
}

/** The theme with its library items under the IDs they got in the project */
export function withThemeAssets(theme: TPackTheme, ids: ReadonlyMap<string, string>): TPackTheme {
	const rename = (id: string): string => ids.get(id) ?? id;
	const parts = theme.parts != null ? Object.fromEntries(Object.entries(theme.parts).map(([element, part]) => [element, part.skin != null ? { ...part, skin: rename(part.skin) } : part])) : undefined;
	return { ...theme, ...(parts != null ? { parts } : {}) };
}

/**
 * A first `AGENTS.md` for New Pack…, from what the film wears: its render, wall, skins by part, Decor and Image.
 * The person adds the mood and what to avoid, which only they know.
 */
export function lookNotes(project: TProject): string {
	const theme = currentLookTheme(project, project.title);
	const skins = Object.entries(theme.parts ?? {}).flatMap(([element, part]) => {
		if (part.skin == null) return [];
		const label = catalogSkin(part.skin)?.label ?? part.skin;
		return [`${label} on ${element === 'marble' ? 'marbles' : `${element}s`} (\`${part.skin}\`)`];
	});
	const decor = [...new Set(project.film.decor.flatMap((item) => decorItem(item.source)?.label ?? []))];
	const image = project.film.image ?? {};
	const imageWords = [image.exposure != null ? `Exposure ${image.exposure > 0 ? '+' : ''}${image.exposure}` : null, image.bloom != null ? `Bloom ${image.bloom}` : null].filter((part) => part != null);
	const lines = [
		`# ${project.title}`,
		'',
		`A look made in MidiMarble on ${resolveTheme(project.film).name}'s render.`,
		'',
		'- **Mood:** ',
		...(theme.wall?.color != null ? [`- **Wall:** ${theme.wall.color}${theme.wall.kind != null ? `, ${theme.wall.kind}` : ''}`] : []),
		...(skins.length > 0 ? [`- **Skins:** ${skins.join(', ')}`] : []),
		...(decor.length > 0 ? [`- **Decor:** ${decor.join(', ')}`] : []),
		...(imageWords.length > 0 ? [`- **Image:** ${imageWords.join(', ')}`] : []),
		'- **Avoid:** '
	];
	return `${lines.join('\n')}\n`;
}

/** What New Pack… refuses as a name: an empty one, or one of a Pack the app comes with */
export function packNameProblem(name: string): string | null {
	const trimmed = name.trim();
	if (trimmed === '') return 'A Pack needs a name';
	if (isBundledPack(toItemId(trimmed))) return `${trimmed} is one of the Packs MidiMarble comes with. Give yours another name.`;
	return null;
}

/** What goes into a Pack of this Mac's own: themes as JSON and project library items by ID */
export interface TPackAdditions {
	themes: { id: string; json: string }[];
	assetIds: string[];
}

/**
 * The film's look as a theme named `themeName`, when given, with the project items it wears, and the items `assetIds`
 * names, for a Pack of this Mac's own. Text items stay out: a Pack holds themes, skins and decor.
 */
export function packAdditions(project: TProject, items: readonly TLibraryItem[], options: { themeName?: string; assetIds?: readonly string[] }): TResult<TPackAdditions, Error> {
	const themeName = options.themeName?.trim();
	if (themeName === '') return Err(new Error('A theme needs a name'));
	const themes = themeName != null ? [currentLookTheme(project, themeName)] : [];
	const ids = [...new Set([...(options.assetIds ?? []), ...themes.flatMap(themeAssetIds)])];
	for (const id of ids) {
		const item = items.find((candidate) => candidate.id === id);
		if (item?.manifest == null) return Err(new Error(`${id} isn't in this project's library, so it can't go into a Pack`));
		if (item.manifest.role === 'text') return Err(new Error(`${item.manifest.label} is a text item; a Pack holds themes, skins and decor`));
	}
	return Ok({ themes: themes.map((theme) => ({ id: theme.id, json: `${JSON.stringify(theme, null, '\t')}\n` })), assetIds: ids });
}

/**
 * The film's own skins and Decor, the ones New Pack… takes along: project items made by an agent, imported or made with
 * Make a Copy that a body wears or a Decor item shows. Items copied in from a Pack stay that Pack's.
 */
export function ownLookItemIds(project: TProject, items: readonly TLibraryItem[]): string[] {
	const worn = new Set(project.film.skins.flatMap((entry) => entry.skin.assetId ?? []));
	const placed = new Set(project.film.decor.flatMap((item) => /^assets\/([^/]+)\/asset\.blend$/.exec(item.source)?.[1] ?? []));
	return ownItems(items).flatMap((item) => ((item.manifest?.role === 'skin' ? worn : placed).has(item.id) ? [item.id] : []));
}

/** The film's own items of `role` that `pack` doesn't hold yet, by label, as an own Pack's ＋ offers them */
export function packItemsToOffer(items: readonly TLibraryItem[], pack: Pick<TPack, 'items'>, role: 'skin' | 'decoration'): TLibraryItem[] {
	const held = new Set(pack.items.map((item) => item.id));
	return ownItems(items)
		.filter((item) => item.manifest?.role === role && !held.has(item.id))
		.sort((a, b) => (a.manifest?.label ?? a.id).localeCompare(b.manifest?.label ?? b.id));
}

/** The name of a theme in `pack` that wears the item, which keeps it in the Pack; null when none does */
export function packThemeWearing(pack: Pick<TPack, 'themes'>, itemId: string): string | null {
	return pack.themes.find((theme) => themeAssetIds(theme).includes(itemId))?.name ?? null;
}

/** The project's items of its own, not copied in from a Pack */
function ownItems(items: readonly TLibraryItem[]): TLibraryItem[] {
	return items.filter((item) => item.manifest != null && item.manifest.pack == null && (item.manifest.role === 'skin' || item.manifest.role === 'decoration'));
}
