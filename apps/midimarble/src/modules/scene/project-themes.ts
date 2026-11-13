import type { TSceneThemeOverrides } from './scene-description';
import { createId, type TFilm, type TFilmTheme, type TPackOrigin, type TPackTheme, type TProject, type TProjectCommand, type TSkin, type TThemePart, type TThemeParts } from '@/modules/project';
import { bundledPackOf, packOrigin, packOriginLine, STARTER_ORIGIN } from './pack-data';
import { catalogSkin, skinElementOf, resolveSkinLook, SKIN_ELEMENTS, skinnedOf, type TSkinElement, type TSkinLook } from './skin-catalog';
import { skinOf, type TSkinned } from './body-skins';

// The one theme a film wears: `film.theme` is a built-in base, what changes its skins and a Pack theme's own Wall and
// Lights. The project's changes are on `film.wall` and `film.lights`, on top of the theme, and every theme keeps them:
// choosing another one changes only `film.theme`, and the Theme row's Reset clears them. The Blender worker reads the
// base plus the colors that result (`themes.py` `resolve_theme`), and a Pack theme's sketch the same.

/** Built-in themes the Blender worker ships, in Library order */
export const BUILT_IN_THEMES: readonly { id: string; label: string; description: string }[] = [
	{ id: 'pegboard', label: 'Pegboard', description: 'Pale pegboard and soft toy colors' },
	{ id: 'studio', label: 'Studio', description: 'Plaster wall, gold platforms and warm studio light' },
	{ id: 'neon', label: 'Neon', description: 'Dark navy wall, glossy pieces with glowing edges that flash when struck' }
];

/** Built-in theme Blender falls back to for an unknown id, `DEFAULT_THEME` in themes.py */
export const DEFAULT_THEME = 'pegboard';

/** The colors a film can change on its base theme, as the scene description names them */
export interface TThemeColors {
	wallColor?: string;
	lightColor?: string;
	glowColor?: string;
	backgroundColor?: string;
}

export type TThemeColorName = keyof TThemeColors;

/** The colors a theme tile shows, in order */
export const THEME_COLOR_FIELDS: readonly { name: TThemeColorName; label: string }[] = [
	{ name: 'wallColor', label: 'Wall' },
	{ name: 'lightColor', label: 'Light' },
	{ name: 'glowColor', label: 'Glow' },
	{ name: 'backgroundColor', label: 'Background' }
];

/** A theme as applied */
export interface TResolvedTheme {
	/** The Pack theme's ID, else the built-in base */
	id: string;
	name: string;
	/** Built-in theme the look starts from */
	base: string;
	glowColor?: string;
	/** What it dresses each element type with: its base's, with its own parts on top */
	parts: Record<TSkinElement, TSkinLook>;
	/** The parts it sets itself */
	ownParts?: TThemeParts;
	/** The Pack it came from */
	pack?: NonNullable<TFilmTheme['pack']>;
}

export function isBuiltInTheme(id: string): boolean {
	return BUILT_IN_THEMES.some((theme) => theme.id === id);
}

function builtInThemeLabel(id: string): string | null {
	return BUILT_IN_THEMES.find((theme) => theme.id === id)?.label ?? null;
}

/** The film's theme. An unknown base draws as the default theme, like in Blender. */
export function resolveTheme(film: Pick<TFilm, 'theme'>): TResolvedTheme {
	const { parts, glowColor, pack } = film.theme;
	const base = isBuiltInTheme(film.theme.base) ? film.theme.base : DEFAULT_THEME;
	return {
		id: pack?.themeId ?? base,
		name: pack?.themeName ?? builtInThemeLabel(base) ?? base,
		base,
		...(glowColor != null ? { glowColor } : {}),
		parts: resolveParts(base, parts),
		...(parts != null ? { ownParts: parts } : {}),
		...(pack != null ? { pack } : {})
	};
}

/**
 * What opening a project says when its theme can't be drawn here, such as one a newer MidiMarble or a Pack's newer
 * version made: it shows Pegboard, and the notice names the Pack. Null while the theme resolves, which every built-in
 * one and every Pack theme on a built-in base does, Pack added or not.
 */
export function missingThemeNotice(film: Pick<TFilm, 'theme'>): string | null {
	if (isBuiltInTheme(film.theme.base)) return null;
	const { pack } = film.theme;
	const name = pack?.themeName ?? film.theme.base;
	const fallback = builtInThemeLabel(DEFAULT_THEME) ?? DEFAULT_THEME;
	return pack != null ? `The theme ${name} from the ${packOrigin(pack.packName)} can't be drawn by this MidiMarble, so the film shows ${fallback}. Choose another theme, or get a newer ${packOrigin(pack.packName)}.` : `The theme ${name} isn't one this MidiMarble has, so the film shows ${fallback}. Choose another theme in the Scene's Theme row.`;
}

function resolveParts(base: string, parts: TThemeParts | null | undefined): Record<TSkinElement, TSkinLook> {
	return Object.fromEntries(SKIN_ELEMENTS.map((element) => [element, resolveSkinLook(base, parts, element)])) as Record<TSkinElement, TSkinLook>;
}

/** What an element wears under the theme, with its own skin's values */
export function resolveElementLook(film: Pick<TFilm, 'theme'>, element: TSkinElement, component?: TSkin | null): TSkinLook {
	const theme = resolveTheme(film);
	return resolveSkinLook(theme.base, theme.ownParts, element, component);
}

/** What a body wears and how, from its own skin, its Group's and the theme's */
export function bodyLook(project: Pick<TProject, 'film' | 'track'>, body: TSkinned): TSkinLook {
	return resolveElementLook(project.film, skinElementOf(body), skinOf(project, body));
}

/** The skin a body shows, by id: a library skin's own, else the built-in one it resolves to */
export function wornSkinId(project: Pick<TProject, 'film' | 'track'>, body: TSkinned): string {
	const assetId = skinOf(project, body)?.assetId;
	return assetId != null && catalogSkin(assetId) == null ? assetId : bodyLook(project, body).skin;
}

/** Select Same Skin: every piece and marble showing the skin this body shows, by its id, like Figma's Select Matching Layers */
export function sameSkinBodies(project: Pick<TProject, 'film' | 'track' | 'marbles'>, body: TSkinned): TSkinned[] {
	const id = wornSkinId(project, body);
	return skinnedOf(project).filter((item) => wornSkinId(project, item) === id);
}

/** The theme's own parts for the scene description; absent without any */
export function sceneThemeParts(film: Pick<TFilm, 'theme'>): TThemeParts | undefined {
	const parts = film.theme.parts;
	return parts != null && Object.keys(parts).length > 0 ? parts : undefined;
}

/** Whether the theme's platforms take their note's color: Color by Note as a theme's default */
export function isThemeColorByNote(film: Pick<TFilm, 'theme'>): boolean {
	return resolveTheme(film).parts.platform.colorSource === 'note';
}

/** Built-in theme the film's look starts from: skins, reactions, title color and render look follow it */
export function baseThemeOf(film: Pick<TFilm, 'theme'>): string {
	return resolveTheme(film).base;
}

/** The Wall under the skin None: plain Pegboard in its color, whatever the theme */
export function noneWallColor(labelColor: string | undefined): string {
	return labelColor ?? themeDefaultColor('pegboard', 'wallColor') ?? '#ffffff';
}

/** The wall color the film sets on its base theme: the project's own, else a Pack theme's; absent for the base's */
function filmWallColor(film: Pick<TFilm, 'theme' | 'wall'>): string | undefined {
	return film.wall.kind === 'none' ? noneWallColor(film.wall.labelColor) : (film.wall.color ?? film.theme.wall?.color);
}

/** The colors the film sets on its base theme, the project's over a Pack theme's, for the scene description and a theme's sketch */
export function appliedColors(film: Pick<TFilm, 'theme' | 'wall' | 'lights'>): TThemeColors {
	const wallColor = filmWallColor(film);
	const lightColor = film.lights.key?.color ?? film.theme.lights?.key?.color;
	const { glowColor } = film.theme;
	const backgroundColor = film.wall.backgroundColor ?? film.theme.wall?.backgroundColor;
	return {
		...(wallColor != null ? { wallColor } : {}),
		...(lightColor != null ? { lightColor } : {}),
		...(glowColor != null ? { glowColor } : {}),
		...(backgroundColor != null ? { backgroundColor } : {})
	};
}

/** The film's colors for the scene description; absent when it wears its base's as they are */
export function sceneThemeOverrides(film: Pick<TFilm, 'theme' | 'wall' | 'lights'>): TSceneThemeOverrides | undefined {
	const entries = Object.entries(appliedColors(film)).filter(([, value]) => typeof value === 'string' && value.length > 0);
	return entries.length > 0 ? (Object.fromEntries(entries.map(([name, value]) => [name, value.toLowerCase()])) as TSceneThemeOverrides) : undefined;
}

/**
 * What each color shows while it is not set: the base theme's own, from `THEMES` in themes.py (linear values turned
 * into display hex). Glow has none: edges take their marble's color.
 */
export function themeDefaultColor(base: string, name: TThemeColorName): string | null {
	const theme = BASE_COLORS[base] ?? BASE_COLORS[DEFAULT_THEME];
	if (theme == null || name === 'glowColor') return null;
	const linear = name === 'wallColor' ? theme.wall : name === 'lightColor' ? theme.light : theme.background;
	return linearToHex(linear);
}

// Linear colors of `THEMES` in themes.py: the wall (Pegboard's `PEGBOARD_COLOR`), the sun and the world
const BASE_COLORS: Record<string, { wall: readonly number[]; light: readonly number[]; background: readonly number[] }> = {
	pegboard: { wall: [0.8, 0.75, 0.68], light: [1.0, 0.96, 0.9], background: [0.72, 0.74, 0.78] },
	studio: { wall: [0.385, 0.34, 0.5], light: [1.0, 0.95, 0.88], background: [0.53, 0.5, 0.62] },
	neon: { wall: [0.006, 0.008, 0.02], light: [0.86, 0.92, 1.0], background: [0.05, 0.06, 0.12] }
};

function linearToHex(linear: readonly number[]): string {
	const toSrgb = (value: number): number => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
	return `#${linear.map((value) => Math.round(Math.max(0, Math.min(1, toSrgb(value))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// MARK: - Commands

/** The relative luminance above which a wall takes dark titles: Pegboard's pale board does, Studio's lavender plaster doesn't */
const LIGHT_WALL_LUMINANCE = 0.7;

/** The title color that reads on a wall: white with its soft shadow, navy only on a wall too light for white */
export function titleColorOnWall(wall: string): string {
	const channel = (start: number): number => {
		const value = Number.parseInt(wall.slice(start, start + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5) > LIGHT_WALL_LUMINANCE ? '#1f3a5f' : '#ffffff';
}

/** What a title reads in when its own color is unset, and the color a new one starts with: it stands apart from the wall the project shows */
export function defaultTitleColor(film: Pick<TFilm, 'theme' | 'wall'>): string {
	return titleColorOnWall(filmWallColor(film) ?? themeDefaultColor(resolveTheme(film).base, 'wallColor') ?? '#ffffff');
}

/**
 * Wears a theme as one edit. The Wall and Lights changes stay on top of it, whichever theme it is; titles and Text still
 * in the old look's title color take the new one's. A marble's color stays: it tells marbles apart
 */
function lookCommands(project: TProject, theme: TFilm['theme']): TProjectCommand[] {
	const oldColor = defaultTitleColor(project.film);
	const newColor = defaultTitleColor({ theme, wall: project.film.wall });
	const isOld = (color: string | undefined): boolean => oldColor !== newColor && color?.toLowerCase() === oldColor;
	const titles = project.film.titles.some((title) => isOld(title.color)) ? { titles: project.film.titles.map((title) => (isOld(title.color) ? { ...title, color: newColor } : title)) } : {};
	const decor = project.film.decor.some((item) => isOld(item.text?.color)) ? { decor: project.film.decor.map((item) => (item.text != null && isOld(item.text.color) ? { ...item, text: { ...item.text, color: newColor } } : item)) } : {};
	return [{ type: 'updateFilm', film: { theme, ...titles, ...decor } }];
}

/** Switches to a built-in theme; a Pack theme's own look leaves with it */
export function themeCommands(project: TProject, base: string): TProjectCommand[] {
	if (JSON.stringify(project.film.theme) === JSON.stringify({ base })) return [];
	return lookCommands(project, { base });
}

/** Wears a Pack's theme: its base, parts and its own Wall, Lights and Image, under the project's changes */
export function packThemeCommands(project: TProject, theme: TPackTheme, origin: TPackOrigin): TProjectCommand[] {
	const { base, parts, glowColor, wall, lights, image } = theme;
	return lookCommands(project, {
		base,
		...(parts != null ? { parts } : {}),
		...(glowColor != null ? { glowColor } : {}),
		...(wall != null && Object.keys(wall).length > 0 ? { wall } : {}),
		...(lights != null && (lights.key != null || lights.added.length > 0) ? { lights } : {}),
		...(image != null && Object.keys(image).length > 0 ? { image } : {}),
		pack: { ...origin, themeId: theme.id, themeName: theme.name }
	});
}

/**
 * The current look as a theme for a Pack, under a new ID: the theme's base and parts, its Wall and Lights with this
 * project's changes on them, and as parts the look most pieces of each element type wear, built-in skins only.
 */
export function currentLookTheme(project: TProject, name: string): TPackTheme {
	const { theme, wall } = project.film;
	const { wallColor, backgroundColor } = appliedColors(project.film);
	const kind = wall.kind === 'none' ? 'pegboard' : (wall.kind ?? theme.wall?.kind);
	const key = theme.lights?.key != null || project.film.lights.key != null ? { ...theme.lights?.key, ...project.film.lights.key } : undefined;
	const lights = { ...(key != null ? { key } : {}), added: [...(theme.lights?.added ?? []), ...project.film.lights.added] };
	const image = { ...theme.image, ...project.film.image };
	const parts = { ...theme.parts, ...currentThemeParts(project) };
	const wallLook = { ...(wallColor != null ? { color: wallColor } : {}), ...(backgroundColor != null ? { backgroundColor } : {}), ...(kind != null ? { kind } : {}) };
	return {
		id: createId('theme'),
		name,
		base: resolveTheme(project.film).base,
		...(Object.keys(parts).length > 0 ? { parts } : {}),
		...(theme.glowColor != null ? { glowColor: theme.glowColor } : {}),
		...(Object.keys(wallLook).length > 0 ? { wall: wallLook } : {}),
		...(lights.key != null || lights.added.length > 0 ? { lights } : {}),
		...(Object.keys(image).length > 0 ? { image } : {})
	};
}

function currentThemeParts(project: TProject): TThemeParts {
	const counts = new Map<TSkinElement, Map<string, { part: TThemePart; count: number }>>();
	for (const piece of skinnedOf(project)) {
		const element = skinElementOf(piece);
		const part = partOf(skinOf(project, piece));
		if (part == null) continue;
		const looks = counts.get(element) ?? new Map<string, { part: TThemePart; count: number }>();
		const key = JSON.stringify(part);
		looks.set(key, { part, count: (looks.get(key)?.count ?? 0) + 1 });
		counts.set(element, looks);
	}
	const parts: TThemeParts = {};
	for (const element of SKIN_ELEMENTS) {
		const looks = [...(counts.get(element)?.values() ?? [])];
		const total = skinnedOf(project).filter((piece) => skinElementOf(piece) === element).length;
		const best = looks.sort((a, b) => b.count - a.count)[0];
		// Only what most of the type wear becomes its default; a few skinned pieces stay exceptions
		if (best != null && best.count * 2 >= total) parts[element] = best.part;
	}
	return parts;
}

/** The part a skin component's choices make; null for a library skin or no choices */
function partOf(skin: TSkin | undefined): TThemePart | null {
	if (skin == null) return null;
	const { assetId, colorSource, onHit, glowColor, variant } = skin;
	if (assetId != null && catalogSkin(assetId) == null) return null;
	const part: TThemePart = {
		...(assetId != null ? { skin: assetId } : {}),
		...(colorSource != null ? { colorSource } : {}),
		...(onHit != null ? { onHit } : {}),
		...(glowColor != null ? { glowColor } : {}),
		...(variant != null ? { variant } : {})
	};
	return Object.keys(part).length > 0 ? part : null;
}

/** The Pack a theme comes from: a Pack theme's own, else the bundled Pack of its built-in base such as Studio's */
export function themePackOf(theme: Pick<TResolvedTheme, 'base' | 'pack'>): TPackOrigin | null {
	return theme.pack ?? bundledPackOf(`theme:${theme.base}`);
}

/** Where a theme comes from, as its tile's quiet line: Starter or its Pack, "· Not Added" where this Mac doesn't have it */
export function themeOrigin(theme: Pick<TResolvedTheme, 'base' | 'pack'>, hasPack: (packId: string) => boolean): string {
	const pack = themePackOf(theme);
	return pack != null ? packOriginLine(pack, hasPack) : STARTER_ORIGIN;
}
