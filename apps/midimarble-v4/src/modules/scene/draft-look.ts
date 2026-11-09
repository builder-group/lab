import type { TRenderPreset } from './export-estimate';
import type { TScenePiece } from './scene-description';
import type { TThemeParts, TWallKind } from '@/modules/project';
import type { TThemeColors } from './project-themes';
import { filmSize } from './export-estimate';
import { resolveSkinLook, skinElement, type TSkinLook } from './skin-catalog';

// Flat colors that approximate the Blender themes for the Film Draft Preview. The values follow
// `blender/mm_worker/themes.py` and `skins.py`, converted from Blender's linear colors to display sRGB and
// shaded toward how the rendered stills look, so a theme reads the same at a glance.

export interface TDraftColors {
	bar: string;
	nub: string;
}

/**
 * Color by Note colors, one per pitch class from C, after the boomwhacker wheel. The same display values as
 * `NOTE_COLORS` in `blender/mm_worker/themes.py`.
 */
const NOTE_COLORS: readonly string[] = [
	[0.86, 0.12, 0.12],
	[0.93, 0.33, 0.1],
	[0.98, 0.55, 0.1],
	[0.98, 0.75, 0.12],
	[0.95, 0.87, 0.16],
	[0.6, 0.84, 0.18],
	[0.2, 0.7, 0.32],
	[0.12, 0.62, 0.62],
	[0.18, 0.42, 0.86],
	[0.44, 0.26, 0.82],
	[0.64, 0.22, 0.74],
	[0.88, 0.26, 0.58]
].map(([r = 0, g = 0, b = 0]) => toHex(r, g, b));

export function noteColor(pitch: number): string {
	const index = ((Math.round(pitch) % 12) + 12) % 12;
	return NOTE_COLORS[index] ?? '#888888';
}

/**
 * Pegboard's toy palette, display colors after Marblie's pastel toy parts: sky, orange and butter, the mix one marble's
 * pieces wear, then coral, mint and lilac, so every marble color has a swatch of its own. `TOY_PALETTE` in themes.py.
 */
export const TOY_PALETTE: readonly string[] = ['#8ac6d6', '#ff9943', '#ffeead', '#f4978e', '#a8dcb6', '#bba7e0'];
/** How many swatches from the start one marble's pieces mix */
const TOY_MIX = 3;
/** The hue in degrees each swatch stands for, matched to a marble's color */
const TOY_HUES = [210, 28, 52, 350, 135, 275];
/** Below this saturation a marble's color has no hue to match and takes butter */
const TOY_GRAY = 0.1;

/**
 * The swatch of the toy palette a marble's pieces wear when there are several marbles: the one nearest its color's hue,
 * so each marble's pieces stay its own (blue to sky, orange to orange, green to mint)
 */
export function toySwatch(labelColor: string): string {
	const value = Number.parseInt(labelColor.replace('#', '').slice(0, 6), 16);
	const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => channel / 255) as [number, number, number];
	const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
	if (!Number.isFinite(value) || max === 0 || (max - min) / max < TOY_GRAY) return TOY_PALETTE[2] ?? '#ffeead';
	const delta = max - min;
	const sector = max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
	const hue = sector * 60;
	const distance = (anchor: number): number => Math.min(Math.abs(hue - anchor), 360 - Math.abs(hue - anchor));
	const nearest = TOY_HUES.reduce((best, anchor, index) => (distance(anchor) < distance(TOY_HUES[best] ?? 0) ? index : best), 0);
	return TOY_PALETTE[nearest] ?? '#ffeead';
}

/**
 * The color Pegboard and Wood skins paint a piece of a marble in. With one marble its pieces mix sky, orange and butter,
 * picked by the piece's ID so a piece keeps its color, as Marblie's toy parts vary; with several, each marble's pieces
 * wear its own swatch, so the runs read apart. The deep marble keeps 3:1 against every swatch.
 */
export function toyColor(labelColor: string, pieceId: string, marbleCount: number): string {
	if (marbleCount > 1) return toySwatch(labelColor);
	// FNV-1a: a stable, even spread over short IDs
	let hash = 0x811c9dc5;
	for (let index = 0; index < pieceId.length; index++) hash = Math.imul(hash ^ pieceId.charCodeAt(index), 0x01000193) >>> 0;
	return TOY_PALETTE[hash % TOY_MIX] ?? '#8ac6d6';
}

/** The peg holes on a wall the Wall layer colors */
const LABELED_WALL_HOLES = 'rgb(72 56 40 / 0.4)';

export interface TWallLook {
	color: string;
	holes: string | null;
	/** Hole radius as a fraction of the 2.5 cm peg pitch; 0.09 when absent */
	holeRadius?: number;
}

/** Track's wall in 2D, 3D and Camera, whatever the theme: Pegboard's pale board from the app's tokens, or the Wall layer's Label Color */
export function trackWall(element: Element, labelColor: string | undefined): TWallLook {
	const style = getComputedStyle(element);
	return labelColor != null
		? { color: labelColor, holes: LABELED_WALL_HOLES }
		: { color: style.getPropertyValue('--track-wall').trim(), holes: style.getPropertyValue('--track-wall-hole').trim() };
}

const DRAFT_WALL_COLORS: Record<string, string> = { studio: '#888296', neon: '#141a2a' };

/**
 * A pale warm pegboard with small soft peg holes for Pegboard, matte lavender plaster for Studio, deep navy for Neon. A
 * project theme's Wall color replaces the base's, and Pegboard keeps its holes.
 */
export function draftWall(theme: string, overrides: Pick<TThemeColors, 'wallColor'> = {}, kind?: TWallKind): TWallLook {
	const color = overrides.wallColor ?? DRAFT_WALL_COLORS[theme] ?? PEGBOARD_WALL;
	// The Wall layer's Skin puts peg holes on any theme or takes them away; Grid draws flat here, its lines are Blender's
	const hasHoles = kind != null ? kind === 'pegboard' : theme !== 'studio' && theme !== 'neon';
	return hasHoles ? { color, holes: PEGBOARD_HOLES, holeRadius: 0.075 } : { color, holes: null };
}

/** Pegboard's wall as the film renders it, `DRAFT_WALLS` in themes.py, and its peg holes' soft shade */
const PEGBOARD_WALL = '#e4e0da';
const PEGBOARD_HOLES = 'rgb(96 84 70 / 0.3)';

/** Pale birch of pegs, hubs and rail posts in Pegboard, `WOOD_GRAIN` in themes.py */
const WOOD = '#d1b895';
/** What the skin None shows on a piece with no label color and no marble */
export const PLAIN_PIECE_COLOR = WOOD;
/** Chrome brackets, rails and hubs in Studio */
const CHROME = '#cfd2d8';
/** A Silver Rail's satin silver wires and ties, Pegboard's rails, `SATIN_SILVER` in themes.py */
const SILVER = '#a9aeb6';
/** Gold bar finishes, after `FINISHES` in themes.py */
const FINISHES: Record<string, string> = {
	gold: '#885e2c',
	copper: '#b8704a',
	silver: '#9c9ea6',
	dark: '#2e3034'
};
/** Dark coated device housing of the Studio Key and Knob skins */
const HOUSING = '#26282d';
/** Gift's red paper and gold ribbon, `GIFT_PAPERS` in skins.py */
const GIFT_PAPER = '#a01522';
const RIBBON = '#d9a520';
/** Color: Skin of a Candy Rail, `CANDY_COLOR` in skins.py */
const CANDY = '#c8202c';

/** What a skin colors itself with, by its Color: null for its own color */
function accentOf(look: TSkinLook, piece: Pick<TScenePiece, 'color' | 'notePitch'>): string | null {
	if (look.colorSource === 'skin') return null;
	return look.colorSource === 'note' && piece.notePitch != null ? noteColor(piece.notePitch) : piece.color;
}

/**
 * Body and accent color of a piece from its scene description entry: its skin, wherever the theme stands, and that skin's
 * Color. `parts` a project theme's parts.
 */
export function draftPieceColors(
	theme: string,
	piece: Pick<TScenePiece, 'type' | 'color' | 'skin' | 'notePitch' | 'toyColor'>,
	overrides: Pick<TThemeColors, 'glowColor'> = {},
	parts?: TThemeParts
): TDraftColors {
	const look = resolveSkinLook(theme, parts, skinElement(piece.type), piece.skin);
	const style = look.skin.split(':')[1] ?? '';
	const accent = accentOf(look, piece);
	// None is a plain piece in its label color, whatever the theme
	if (style === 'none') return { bar: accent ?? WOOD, nub: WOOD };
	// Two satin silver wires with silver ties, on birch pegs, built like the Bowl
	if (style === 'silver' && piece.type === 'rail') return { bar: accent ?? SILVER, nub: accent ?? SILVER };
	// Glowing skins: what reads is the glow, in their marble's or note's hue
	if (style === 'neon' || style === 'glow') return neonColors(piece.type, accent ?? GLOW_SKIN, look.glowColor ?? overrides.glowColor ?? null);
	if (style === 'pegboard' || style === 'wood') {
		// A Wood Bowl is a Silver Rail's satin silver wires on birch pegs and plays no note
		if (piece.type === 'bowl') return { bar: accent ?? SILVER, nub: accent ?? SILVER };
		// A marble's pieces wear the toy palette, which its deep marble stays readable on
		const body = accent == null ? WOOD : accent === piece.color ? (piece.toyColor ?? toySwatch(piece.color)) : accent;
		return piece.type === 'tunnel' ? { bar: body, nub: shade(body, 0.75) } : { bar: body, nub: WOOD };
	}
	switch (piece.type) {
		case 'platform': {
			if (style === 'gift') return { bar: accent ?? GIFT_PAPER, nub: RIBBON };
			// Devices draw their key, lens or grille as marks on top (`draftSkinMarks`); the bar is their housing
			const [device] = style.split('-');
			if (device === 'key' || device === 'knob' || style === 'dark-housing') return { bar: HOUSING, nub: CHROME };
			if (device === 'device' || style === 'chrome-device') return { bar: FINISHES['silver'] ?? CHROME, nub: CHROME };
			if (style === 'plate-wood') return { bar: accent ?? WOOD, nub: CHROME };
			if (style === 'plate-copper') return { bar: accent ?? FINISHES['copper'] ?? CHROME, nub: CHROME };
			return { bar: accent ?? FINISHES[style] ?? FINISHES['gold'] ?? CHROME, nub: CHROME };
		}
		case 'windmill':
			return { bar: accent ?? FINISHES['gold'] ?? CHROME, nub: CHROME };
		case 'tunnel':
			return { bar: accent ?? '#e9ecf2', nub: CHROME };
		default:
			return { bar: accent ?? (style === 'candy' ? CANDY : CHROME), nub: '#9da1a8' };
	}
}

/**
 * A skin's shape cue on a platform's front face in the Draft Preview: a rectangle from `x0` to `x1` along the bar
 * (-0.5 at its left end, 0.5 at its right) and `y0` to `y1` across it (-0.5 at the bottom, 0.5 at the top)
 */
export interface TDraftMark {
	x0: number;
	x1: number;
	y0: number;
	y1: number;
	color: string;
}

/**
 * Marks that tell a platform skin apart in the Draft Preview, after `platform_spec` and `device_spec` in skins.py: chrome
 * end caps on a plain bar, end blocks in the trim finish and a dark grille on a Device, the white key of a Key and the
 * red lens at the outer end of a Knob. Empty for Pegboard and Neon platforms and other pieces.
 */
export function draftSkinMarks(theme: string, piece: Pick<TScenePiece, 'type' | 'skin'> & { angle?: number }, parts?: TThemeParts): TDraftMark[] {
	if (piece.type !== 'platform') return [];
	const look = resolveSkinLook(theme, parts, 'platform', piece.skin);
	const style = look.skin.split(':')[1] ?? '';
	if (style === 'pegboard' || style === 'neon' || style === 'none') return [];
	if (style === 'gift') return [{ x0: -0.06, x1: 0.06, y0: -0.5, y1: 0.5, color: RIBBON }, { x0: -0.5, x1: 0.5, y0: -0.07, y1: 0.07, color: RIBBON }];
	const [device, trim = 'gold'] = style.split('-');
	if (device === 'key') return [{ x0: -0.27, x1: 0.39, y0: 0.08, y1: 0.5, color: KEY_WHITE }];
	if (device === 'knob') {
		// The lens sits at the end the bar slopes down to, like `device_spec`
		const side = (piece.angle ?? 0) >= 0 ? -1 : 1;
		const [inner, outer] = [side * 0.12, side * 0.46];
		return [{ x0: Math.min(inner, outer), x1: Math.max(inner, outer), y0: -0.28, y1: 0.28, color: KNOB_RED }];
	}
	if (device === 'device') {
		const ends = FINISHES[look.variant ?? trim] ?? FINISHES['gold'] ?? CHROME;
		const slots = Array.from({ length: 7 }, (_, index) => {
			const x = -0.25 + (0.5 * index) / 6;
			return { x0: x - 0.022, x1: x + 0.022, y0: -0.25, y1: 0.18, color: SLOT };
		});
		return [{ x0: -0.5, x1: -0.34, y0: -0.5, y1: 0.5, color: ends }, { x0: 0.34, x1: 0.5, y0: -0.5, y1: 0.5, color: ends }, ...slots];
	}
	return [
		{ x0: -0.5, x1: -0.44, y0: -0.5, y1: 0.5, color: CHROME },
		{ x0: 0.44, x1: 0.5, y0: -0.5, y1: 0.5, color: CHROME }
	];
}

/** The white key of the Key skin, `key_material` in themes.py */
const KEY_WHITE = '#dcdee0';
/** The Knob skin's glowing red lens, `KNOB_GLOW` in skins.py */
const KNOB_RED = '#e0261c';
/** The Device skin's dark grille slots, `slot_material` in themes.py */
const SLOT = '#141418';

/** Dark gloss mounts and posts of Neon, `neon_mount_material` in themes.py */
const NEON_MOUNT = '#1c2030';

/** A marble in the Draft Preview: its body color and, for a pearl marble, the colored rim around it */
export interface TDraftMarble {
	body: string;
	rim: string | null;
	/** Pearl: near white with its marble's hue on the rim. Deep: its marble's hue made dark. */
	tone: 'pearl' | 'deep';
	/** A marble skin drawn over the body: the vanes of Glass, the mirror of Metal, the smoke of Magic */
	finish?: { kind: 'glass' | 'metal' | 'magic'; color: string; second: string };
}

/** `Skin` colors of the marble skins that have one, `GLASS_SKIN` and `MAGIC_SKIN` in skin_materials.py */
const GLASS_SKIN = '#1f6fe0';
const GLASS_GREEN_SKIN = '#0c8a3a';
const MAGIC_SKIN = '#7a3cff';
/** `GLOW_SKIN_COLOR` in skins.py: Color: Skin on a glowing skin */
const GLOW_SKIN = '#39c8ff';

/** The contrast a marble keeps against its wall and its own pieces, as WCAG's 3:1 for graphics */
export const MARBLE_CONTRAST = 3;

/**
 * A marble's look in a theme. The marble is the subject of the film, so it stands apart from its wall and its own
 * pieces in every theme: pearl white with its marble's hue on the rim on a dark wall (Neon), or its marble's hue made
 * deep on a light one (Pegboard's pale board, Studio's lavender), whichever contrasts more with both. A project theme's
 * Wall color can change the choice. The same rule as `marble_look` in themes.py.
 */
export function draftMarble(theme: string, color: string, overrides: Pick<TThemeColors, 'wallColor'> = {}, skin?: TSkinLook): TDraftMarble {
	return marbleLook(theme, color, overrides, skin).marble;
}

/**
 * The lower of a marble's contrasts against its wall and its own pieces, which the theme's choice of marble keeps at `MARBLE_CONTRAST`
 */
export function marbleContrast(theme: string, color: string, overrides: Pick<TThemeColors, 'wallColor'> = {}, skin?: TSkinLook): number {
	return marbleLook(theme, color, overrides, skin).contrast;
}

function marbleLook(theme: string, color: string, overrides: Pick<TThemeColors, 'wallColor'>, skin?: TSkinLook): { marble: TDraftMarble; contrast: number } {
	const around = [draftWall(theme, overrides).color, ...marbleSurfaces(theme, color)];
	const lowest = (body: string): number => Math.min(...around.map((other) => contrastRatio(body, other)));
	const hue = saturate(color, 1);
	const pearl: TDraftMarble = { body: tint(hue, PEARL_WHITE), rim: hue, tone: 'pearl' };
	const deep: TDraftMarble = { body: deepColor(color, deepLuminance(around)), rim: null, tone: 'deep' };
	const chosen = (marble: TDraftMarble): { marble: TDraftMarble; contrast: number } => ({ marble, contrast: lowest(marble.body) });
	switch (skin?.skin) {
		case 'marble:none':
			return chosen({ body: color, rim: null, tone: 'deep' });
		case 'marble:pearl':
			return chosen(skin.colorSource === 'skin' ? { ...pearl, body: tint('#d0d4dc', PEARL_WHITE), rim: null } : pearl);
		case 'marble:deep':
			return chosen(deep);
		case 'marble:glass':
		case 'marble:glass-green': {
			const glass = saturate(skin.colorSource === 'skin' ? (skin.skin === 'marble:glass-green' ? GLASS_GREEN_SKIN : GLASS_SKIN) : color, 1);
			const look = chosen({ body: tint(glass, 0.55), rim: null, tone: 'pearl', finish: { kind: 'glass', color: glass, second: '#ffffff' } });
			// Glass reads by its swirl's color, which a lightness ratio can't see: a green swirl on a cream wall is close in
			// lightness and plain to see, so a swirl far enough in color from all around it counts as reading
			return around.every((other) => colorDistance(glass, other) >= GLASS_COLOR_DISTANCE) ? { ...look, contrast: Math.max(look.contrast, MARBLE_CONTRAST) } : look;
		}
		case 'marble:metal': {
			const tone = skin.colorSource === 'marble' ? tint(saturate(color, 1), 0.35) : '#b8bcc4';
			return chosen({ body: tone, rim: null, tone: 'pearl', finish: { kind: 'metal', color: tone, second: '#1c1e22' } });
		}
		case 'marble:magic': {
			const smoke = saturate(skin.colorSource === 'skin' ? MAGIC_SKIN : color, 1);
			return chosen({ body: deepColor(smoke), rim: smoke, tone: 'deep', finish: { kind: 'magic', color: smoke, second: skin.glowColor ?? tint(smoke, 0.4) } });
		}
		default:
			break;
	}
	// Studio's marble is Deep Glass in every color, the reference's deep blue hero (`deep_glass_marble_material`)
	if (theme === 'studio') return chosen(deep);
	const [pearlContrast, deepContrast] = [lowest(pearl.body), lowest(deep.body)];
	return pearlContrast >= deepContrast ? { marble: pearl, contrast: pearlContrast } : { marble: deep, contrast: deepContrast };
}

/**
 * Surfaces a marble must stand apart from in lightness, without Color by Note: every swatch of Pegboard's toy palette and
 * its Silver Rail, Neon's deep body in its hue. Studio has none: a glass marble reads by its color on dark gold, as in the reference.
 * `marble_surfaces` in themes.py.
 */
function marbleSurfaces(theme: string, color: string): string[] {
	if (theme === 'studio') return [];
	if (theme === 'neon') return [saturate(color, NEON_BODY_VALUE)];
	return [...TOY_PALETTE, SILVER];
}

/** `color` at full saturation, dark enough to reach `DEEP_LUMINANCE`, found by halving like `deep_color` in themes.py */
/** How light a deep body may be and still keep `MARBLE_CONTRAST` against the darkest of `around`, `deep_luminance` in themes.py */
function deepLuminance(around: readonly string[]): number {
	const darkest = Math.min(...around.map(luminance));
	return Math.min(DEEP_LUMINANCE_LIGHTEST, Math.max(DEEP_LUMINANCE_DARKEST, (darkest + 0.05) / MARBLE_CONTRAST - 0.05));
}

function deepColor(color: string, target = DEEP_LUMINANCE): string {
	let [low, high] = [0, 1];
	for (let step = 0; step < 24; step++) {
		const middle = (low + high) / 2;
		if (luminance(saturate(color, middle)) > target) high = middle;
		else low = middle;
	}
	return saturate(color, low);
}

/** Share of white in a pearl marble's body in display colors, `PEARL_WHITE` in themes.py */
const PEARL_WHITE = 0.8;
/** Relative luminance of a deep marble, `DEEP_LUMINANCE` in themes.py */
const DEEP_LUMINANCE = 0.05;
/** A deep body on a lighter wall can be lighter too, so a pale wall shows its hue rather than a near-black ball, `DEEP_LUMINANCE_LIGHTEST` in themes.py */
const DEEP_LUMINANCE_LIGHTEST = 0.07;
/** Darker still where what it rolls over is dark, `DEEP_LUMINANCE_DARKEST` in themes.py */
const DEEP_LUMINANCE_DARKEST = 0.03;
/** Brightness of a Neon body in its hue */
const NEON_BODY_VALUE = 0.62;

/** WCAG contrast ratio of two display colors, 1 to 21 */
export function contrastRatio(a: string, b: string): number {
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (high + 0.05) / (low + 0.05);
}

/** Distance between two display colors in RGB, 0 to about 441 */
function colorDistance(a: string, b: string): number {
	const channels = (color: string): number[] => {
		const value = Number.parseInt(color.replace('#', '').slice(0, 6), 16);
		return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
	};
	const [first, second] = [channels(a), channels(b)];
	return Math.hypot(...first.map((channel, index) => channel - (second[index] ?? 0)));
}

// RGB distance at which a glass swirl stands apart from what is around it
const GLASS_COLOR_DISTANCE = 120;

/** WCAG relative luminance of a display color */
function luminance(color: string): number {
	const value = Number.parseInt(color.replace('#', '').slice(0, 6), 16);
	if (!Number.isFinite(value)) return 0;
	const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
		const c = channel / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether the theme's pieces glow, so the Draft Preview draws a soft halo around them like Blender's bloom */
export function draftGlows(theme: string): boolean {
	return theme === 'neon';
}

/**
 * Neon pieces in the hue of their marble or note at full saturation, after `neon_colors` in skins.py: what reads
 * is the glow, so platforms, tunnels and windmills show their lit color with a deeper body, and rails and
 * Bowls are tube lights on dark posts
 */
function neonColors(type: string, color: string, glowColor: string | null): TDraftColors {
	// A project theme's Glow lights every edge in one color, like `neon_colors` with `glow`
	const glow = glowColor ?? saturate(color, 1);
	const body = saturate(color, NEON_BODY_VALUE);
	switch (type) {
		case 'platform':
			return { bar: glow, nub: NEON_MOUNT };
		case 'tunnel':
		case 'windmill':
			return { bar: body, nub: glow };
		default:
			return { bar: glow, nub: NEON_MOUNT };
	}
}

/** `color` at full saturation and brightness `value`, like `neon_color` in themes.py; a gray turns a cool blue-white */
function saturate(color: string, value: number): string {
	const rgb = Number.parseInt(color.replace('#', '').slice(0, 6), 16);
	if (!Number.isFinite(rgb)) return color;
	const r = ((rgb >> 16) & 255) / 255;
	const g = ((rgb >> 8) & 255) / 255;
	const b = (rgb & 255) / 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	if (max === 0 || (max - min) / max < 0.08) return toHex(value * 0.82, value * 0.9, value);
	const saturation = Math.max((max - min) / max, 0.88);
	// Scale each channel's distance below the maximum to the new saturation, then to the new brightness
	const channel = (c: number): number => value * (1 - ((max - c) / (max - min)) * saturation);
	return toHex(channel(r), channel(g), channel(b));
}

/** Seconds a timed title takes to fade, the same as `FADE` in walltext.py */
export const TITLE_FADE = 0.25;

/**
 * Height of a screen title's center above the frame center, as a fraction of the half frame height: the same as
 * `SCREEN_HEIGHTS` in walltext.py and `SCREEN_TITLE_HEIGHTS` in render.py
 */
export const SCREEN_TITLE_HEIGHT: Record<'caption' | 'songName' | 'endCard', number> = { caption: 0.8, songName: 0.3, endCard: 0 };
/** Outline width and shadow offset over the font size of a screen title without a plate, `SCREEN_TITLE_OUTLINE` and `SCREEN_TITLE_DROP` in render.py */
const SCREEN_TITLE_OUTLINE = 1 / 18;
const SCREEN_TITLE_DROP = 1 / 14;
/** Font size over letter height of a screen title, `SCREEN_TITLE_FONT_SCALE` in render.py */
const SCREEN_TITLE_FONT_SCALE = 1.4;
/** The encoder's font for screen titles, `SCREEN_TITLE_FONTS` in render.py */
export const SCREEN_TITLE_FONT = '"Arial Rounded MT Bold", "Arial", sans-serif';

/** A screen title as the encoder draws it, in pixels of a frame of `height`: font size, backing padding and shadow */
export interface TScreenTitleLayout {
	center: { x: number; y: number };
	fontSize: number;
	/** The backing box extends this far around the text */
	padding: number;
	/** Downward offset of the text's shadow */
	shadow: number;
	/** Width of the dark outline and offset of the soft shadow of a title without a plate */
	outline: number;
	drop: number;
}

/**
 * Where and how big a Caption, Song Name or End Card sits in a frame of `width` by `height` CSS pixels, scaled from
 * `screen_title_filters` in render.py at the film's `filmHeight`; a title with a plate gets a soft dark box `padding`
 * around the text and a shadow `shadow` below it, one without a thin dark `outline` and a soft shadow `drop` below
 */
export function screenTitleLayout(style: keyof typeof SCREEN_TITLE_HEIGHT, size: number, frame: { width: number; height: number }, filmHeight: number): TScreenTitleLayout {
	const scale = frame.height / Math.max(1, filmHeight);
	// The encoder rounds to whole film pixels; the preview keeps the fractions
	const filmFont = Math.max(8, size * filmHeight * SCREEN_TITLE_FONT_SCALE);
	return {
		center: { x: frame.width / 2, y: (frame.height / 2) * (1 - SCREEN_TITLE_HEIGHT[style]) },
		fontSize: filmFont * scale,
		padding: Math.max(4, filmFont / 3) * scale,
		shadow: Math.max(1, filmFont / 24) * scale,
		outline: Math.max(1, filmFont * SCREEN_TITLE_OUTLINE) * scale,
		drop: Math.max(1, filmFont * SCREEN_TITLE_DROP) * scale
	};
}

/**
 * A screen title in the Draft Preview frame of `frame` CSS pixels. The project frame is only an aspect (9 by 16), so
 * the encoder's whole-pixel rounding and minimum sizes use the pixel height of the film the preset exports
 */
export function previewScreenTitleLayout(
	style: keyof typeof SCREEN_TITLE_HEIGHT,
	size: number,
	frame: { width: number; height: number },
	projectFrame: { width: number; height: number },
	preset: TRenderPreset
): TScreenTitleLayout {
	return screenTitleLayout(style, size, frame, filmSize(projectFrame, preset).height);
}

/** A title's plate in the encoder: black at 28 %, shadow black at 35 %; without a plate, its outline black at 55 % */
export const SCREEN_TITLE_BACKING = 'rgb(0 0 0 / 0.28)';
export const SCREEN_TITLE_SHADOW = 'rgb(0 0 0 / 0.35)';
export const SCREEN_TITLE_OUTLINE_COLOR = 'rgb(0 0 0 / 0.55)';

/**
 * Opacity of a title at `time` for its optional In and Out times, fading like the Blender worker: up over
 * `TITLE_FADE` after In, down over the `TITLE_FADE` before Out
 */
export function titleOpacity(time: number, range: { in?: number; out?: number }): number {
	const start = Math.max(0, range.in ?? 0);
	const end = range.out ?? Infinity;
	if (time < start || time >= end) return 0;
	const fade = Number.isFinite(end) ? Math.min(TITLE_FADE, (end - start) / 2) : TITLE_FADE;
	let opacity = 1;
	if (start > 0) opacity = Math.min(opacity, (time - start) / fade);
	if (Number.isFinite(end)) opacity = Math.min(opacity, (end - time) / fade);
	return Math.max(0, Math.min(1, opacity));
}

function tint(color: string, amount: number): string {
	const value = Number.parseInt(color.replace('#', '').slice(0, 6), 16);
	if (!Number.isFinite(value)) return color;
	const mix = (channel: number): number => (channel / 255) * (1 - amount) + amount;
	return toHex(mix((value >> 16) & 255), mix((value >> 8) & 255), mix(value & 255));
}

function shade(color: string, factor: number): string {
	const value = Number.parseInt(color.replace('#', '').slice(0, 6), 16);
	if (!Number.isFinite(value)) return color;
	return toHex((((value >> 16) & 255) / 255) * factor, (((value >> 8) & 255) / 255) * factor, ((value & 255) / 255) * factor);
}

function toHex(r: number, g: number, b: number): string {
	return `#${[r, g, b].map((channel) => Math.round(Math.max(0, Math.min(1, channel)) * 255).toString(16).padStart(2, '0')).join('')}`;
}
