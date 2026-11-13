import type { TScenePiece } from './scene-description';
import type { TThemeParts, TWallKind } from '@/modules/project';
import type { TThemeColors } from './project-themes';
import { resolveSkinLook, type TSkinLook } from './skin-catalog';

// Display colors the app works out itself: the app's look (Track's Pegboard toy palette, which Film's preview in the app's look
// draws too), the toy color and marble rules the Blender worker shares, and a Pack theme's sketch. The values follow
// `blender/mm_worker/themes.py` and `skins.py`, converted from Blender's linear colors to display sRGB.

export interface TPieceColors {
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

/**
 * The app's wall in Track's 2D, 3D and Camera views and Film's preview in the app's look, whatever the theme: Pegboard's pale board
 * from the app's tokens, or the Wall layer's Label Color
 */
export function trackWall(element: Element, labelColor: string | undefined): TWallLook {
	const style = getComputedStyle(element);
	return labelColor != null
		? { color: labelColor, holes: LABELED_WALL_HOLES }
		: { color: style.getPropertyValue('--track-wall').trim(), holes: style.getPropertyValue('--track-wall-hole').trim() };
}

/** Pale birch of pegs, hubs and rail posts in Pegboard, `WOOD_GRAIN` in themes.py */
const WOOD = '#d1b895';
/** What the skin None shows on a piece with no label color and no marble */
export const PLAIN_PIECE_COLOR = WOOD;
/** A Silver Rail's satin silver wires and ties, Pegboard's rails, `SATIN_SILVER` in themes.py */
const SILVER = '#a9aeb6';

/**
 * A piece in the app's look, Pegboard's toy look whatever the project's theme: its body in `toy`, its marble's toy palette
 * color, or plain birch without a marble, on birch pegs; a Tunnel's rim a shade darker; rails and Bowls the Silver
 * Rail's satin silver wires and ties
 */
export function toyPieceColors(type: string, toy: string | null): TPieceColors {
	if (type === 'rail' || type === 'bowl') return { bar: SILVER, nub: SILVER };
	const body = toy ?? WOOD;
	return type === 'tunnel' ? { bar: body, nub: shade(body, 0.75) } : { bar: body, nub: WOOD };
}

const THEME_WALL_COLORS: Record<string, string> = { studio: '#888296', neon: '#141a2a' };

/**
 * A theme's wall in display colors, for its marble's contrast and a Pack theme's sketch: a pale warm pegboard with small
 * soft peg holes for Pegboard, matte lavender plaster for Studio, deep navy for Neon. A project theme's Wall color
 * replaces the base's, and Pegboard keeps its holes. `DRAFT_WALLS` in themes.py.
 */
export function themeWall(theme: string, overrides: Pick<TThemeColors, 'wallColor'> = {}, kind?: TWallKind): TWallLook {
	const color = overrides.wallColor ?? THEME_WALL_COLORS[theme] ?? PEGBOARD_WALL;
	// The Wall layer's Skin puts peg holes on any theme or takes them away
	const hasHoles = kind != null ? kind === 'pegboard' : theme !== 'studio' && theme !== 'neon';
	return hasHoles ? { color, holes: PEGBOARD_HOLES, holeRadius: 0.075 } : { color, holes: null };
}

/** Pegboard's wall as the film renders it, `DRAFT_WALLS` in themes.py, and its peg holes' soft shade */
const PEGBOARD_WALL = '#e4e0da';
const PEGBOARD_HOLES = 'rgb(96 84 70 / 0.3)';

/** Chrome brackets in Studio */
const CHROME = '#cfd2d8';
/** Gold bar finishes, after `FINISHES` in themes.py */
const FINISHES: Record<string, string> = {
	gold: '#885e2c',
	copper: '#b8704a',
	silver: '#9c9ea6',
	dark: '#2e3034'
};
/** Dark coated device housing of the Studio Key and Knob skins */
const HOUSING = '#26282d';
/** Gift's red paper, `GIFT_PAPERS` in skins.py */
const GIFT_PAPER = '#a01522';

/** What a skin colors itself with, by its Color: null for its own color */
function accentOf(look: TSkinLook, piece: Pick<TScenePiece, 'color' | 'notePitch'>): string | null {
	if (look.colorSource === 'skin') return null;
	return look.colorSource === 'note' && piece.notePitch != null ? noteColor(piece.notePitch) : piece.color;
}

/**
 * The color a theme's platform reads as at a glance, for a Pack theme's sketch: its skin, wherever the theme stands, and
 * that skin's Color. `parts` a project theme's parts.
 */
export function themePlatformColor(
	theme: string,
	piece: Pick<TScenePiece, 'color' | 'skin' | 'notePitch' | 'toyColor'>,
	overrides: Pick<TThemeColors, 'glowColor'> = {},
	parts?: TThemeParts
): string {
	const look = resolveSkinLook(theme, parts, 'platform', piece.skin);
	const style = look.skin.split(':')[1] ?? '';
	const accent = accentOf(look, piece);
	// None is a plain piece in its label color, whatever the theme
	if (style === 'none') return accent ?? WOOD;
	// Glowing skins: what reads is the glow, in their marble's or note's hue, or a theme's Glow color
	if (style === 'neon' || style === 'glow') return look.glowColor ?? overrides.glowColor ?? saturate(accent ?? GLOW_SKIN, 1);
	// A marble's pieces wear the toy palette, which its deep marble stays readable on
	if (style === 'pegboard' || style === 'wood') return accent == null ? WOOD : accent === piece.color ? (piece.toyColor ?? toySwatch(piece.color)) : accent;
	if (style === 'gift') return accent ?? GIFT_PAPER;
	const [device] = style.split('-');
	if (device === 'key' || device === 'knob' || style === 'dark-housing') return HOUSING;
	if (device === 'device' || style === 'chrome-device') return FINISHES['silver'] ?? CHROME;
	if (style === 'plate-wood') return accent ?? WOOD;
	if (style === 'plate-copper') return accent ?? FINISHES['copper'] ?? CHROME;
	return accent ?? FINISHES[style] ?? FINISHES['gold'] ?? CHROME;
}

/** A marble in a theme: its body color and, for a pearl marble, the colored rim around it */
export interface TThemeMarble {
	body: string;
	rim: string | null;
	/** Pearl: near white with its marble's hue on the rim. Deep: its marble's hue made dark. */
	tone: 'pearl' | 'deep';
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
export function themeMarble(theme: string, color: string, overrides: Pick<TThemeColors, 'wallColor'> = {}, skin?: TSkinLook): TThemeMarble {
	return marbleLook(theme, color, overrides, skin).marble;
}

/**
 * The lower of a marble's contrasts against its wall and its own pieces, which the theme's choice of marble keeps at `MARBLE_CONTRAST`
 */
export function marbleContrast(theme: string, color: string, overrides: Pick<TThemeColors, 'wallColor'> = {}, skin?: TSkinLook): number {
	return marbleLook(theme, color, overrides, skin).contrast;
}

function marbleLook(theme: string, color: string, overrides: Pick<TThemeColors, 'wallColor'>, skin?: TSkinLook): { marble: TThemeMarble; contrast: number } {
	const around = [themeWall(theme, overrides).color, ...marbleSurfaces(theme, color)];
	const lowest = (body: string): number => Math.min(...around.map((other) => contrastRatio(body, other)));
	const hue = saturate(color, 1);
	const pearl: TThemeMarble = { body: tint(hue, PEARL_WHITE), rim: hue, tone: 'pearl' };
	const deep: TThemeMarble = { body: deepColor(color, deepLuminance(around)), rim: null, tone: 'deep' };
	const chosen = (marble: TThemeMarble): { marble: TThemeMarble; contrast: number } => ({ marble, contrast: lowest(marble.body) });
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
			const look = chosen({ body: tint(glass, 0.55), rim: null, tone: 'pearl' });
			// Glass reads by its swirl's color, which a lightness ratio can't see: a green swirl on a cream wall is close in
			// lightness and plain to see, so a swirl far enough in color from all around it counts as reading
			return around.every((other) => colorDistance(glass, other) >= GLASS_COLOR_DISTANCE) ? { ...look, contrast: Math.max(look.contrast, MARBLE_CONTRAST) } : look;
		}
		case 'marble:metal':
			return chosen({ body: skin.colorSource === 'marble' ? tint(saturate(color, 1), 0.35) : '#b8bcc4', rim: null, tone: 'pearl' });
		case 'marble:magic': {
			const smoke = saturate(skin.colorSource === 'skin' ? MAGIC_SKIN : color, 1);
			return chosen({ body: deepColor(smoke), rim: smoke, tone: 'deep' });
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

/** How light a deep body may be and still keep `MARBLE_CONTRAST` against the darkest of `around`, `deep_luminance` in themes.py */
function deepLuminance(around: readonly string[]): number {
	const darkest = Math.min(...around.map(luminance));
	return Math.min(DEEP_LUMINANCE_LIGHTEST, Math.max(DEEP_LUMINANCE_DARKEST, (darkest + 0.05) / MARBLE_CONTRAST - 0.05));
}

/** `color` at full saturation, dark enough to reach `target`, found by halving like `deep_color` in themes.py */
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
