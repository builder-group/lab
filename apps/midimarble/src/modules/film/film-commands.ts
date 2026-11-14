import type { TLibraryItem } from '@/modules/scene';
import { isTimeAnchor, TEXT_DECOR_SOURCE, type TDecor, type TDecorText, type TProject, type TProjectCommand, type TScreenTextStyle, type TSkin, type TSkinTarget, type TVec2 } from '@/modules/project';
import { sampleCameraTrack, filmCamera } from '@/modules/camera';
import { getPieceDefinition, gravityOf, trajectoryAt, type TSimulationResult } from '@/modules/simulation';
import { imageToWall } from './image-to-wall';
import { BUILT_IN_THEMES, groupSkinOf, isColumnLook, newDecor, ownSkin, resolveTheme, resetKeyLightCommands, imageCommands, setDecorList, setSkinCommand, targetOf, wallCommands, skinnedOf, type TSkinElement, type TSkinned, stageBand } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';


// Project edits made from the Film workspace. Each function returns the commands of one undoable edit.

export interface TThemePreset {
	id: string;
	label: string;
	description: string;
	/** Rendered still of Jingle Bells in the theme, plain and with Color by Note */
	previewUrl: string;
	notePreviewUrl: string;
}

/** The built-in themes with their stills; unknown themes fall back to Pegboard in the Blender worker */
export const themePresets: readonly TThemePreset[] = BUILT_IN_THEMES.map((theme) => ({ ...theme, previewUrl: publicUrl(`themes/${theme.id}-plain.jpg`), notePreviewUrl: publicUrl(`themes/${theme.id}-note.jpg`) }));

/**
 * Sets a built-in skin on what the scope covers in one edit, keeping their property overrides: the theme's own skin clears
 * their skin instead, so they follow the theme again
 */
export function builtInSkinCommands(project: TProject, scope: TSkinScope, skinId: string): TProjectCommand[] {
	const element = skinId.split(':')[0] as TSkinElement;
	return resolveTheme(project.film).parts[element]?.skin !== skinId ? skinCommands(project, scope, skinId) : followThemeSkinCommands(project, skinScopeTargets(project, scope), skinId);
}

/**
 * They show the theme's skin `themeSkinId` again and keep their property overrides. A piece whose Group wears another
 * skin would show the Group's without a skin of its own, so it names the theme's.
 */
function followThemeSkinCommands(project: TProject, targets: readonly TSkinTarget[], themeSkinId: string): TProjectCommand[] {
	return targets.flatMap((target) => {
		const skin = ownSkin(project.film, target);
		const piece = target.kind === 'piece' ? project.track.pieces.find((item) => item.id === target.id) : undefined;
		const groupSkinId = piece != null ? groupSkinOf(project, piece)?.assetId : undefined;
		if (groupSkinId != null && groupSkinId !== themeSkinId) return [setSkinCommand(target, { ...skin, assetId: themeSkinId })];
		if (skin == null) return [];
		const { assetId: _assetId, ...rest } = skin;
		return [setSkinCommand(target, rest)];
	});
}

/** The skin properties the inspector edits, with null removing an override so the theme's value shows again */
export type TSkinPropertyPatch = { [K in 'colorSource' | 'onHit' | 'glowColor' | 'glowFrom' | 'hitStrength' | 'hitDecay' | 'hitFadeIn' | 'litUntil' | 'variant' | 'fit']?: TSkin[K] | null } & { property?: { name: string; value: number | string | null } };

/** Changes skin properties of bodies or Groups, as one edit */
export function skinPropertyCommands(project: TProject, targets: readonly TSkinTarget[], patch: TSkinPropertyPatch): TProjectCommand[] {
	return targets.map((target) => {
		const own = ownSkin(project.film, target);
		const { property, ...fields } = patch;
		const merged: Record<string, unknown> = { ...own, ...fields };
		if (property != null) {
			const others = Object.entries(own?.properties ?? {}).filter(([name]) => name !== property.name);
			const entries = property.value != null ? [...others, [property.name, property.value] as const] : others;
			merged['properties'] = entries.length > 0 ? Object.fromEntries(entries) : null;
		}
		return setSkinCommand(target, Object.fromEntries(Object.entries(merged).filter(([, value]) => value != null)) as TSkin);
	});
}

/** Reset to Theme: bodies or Groups lose their own skin and properties, as one edit. Fit isn't a change, so it stays. */
export function resetToThemeCommands(project: TProject, targets: readonly TSkinTarget[]): TProjectCommand[] {
	return targets.flatMap((target): TProjectCommand[] => {
		const skin = ownSkin(project.film, target);
		if (skin == null || !isSkinChange(skin)) return [];
		return [setSkinCommand(target, skin.fit != null ? { fit: skin.fit } : null)];
	});
}

/** Whether an entry changes anything over the theme: Fit alone doesn't, as a body's size never changes its skin */
function isSkinChange(skin: TSkin): boolean {
	return Object.entries(skin).some(([name, value]) => name !== 'fit' && value != null);
}

/** What wears something of its own over the theme; a flattened Zigzag's column look is the Pattern's, not a hand change */
function handSkinnedTargets(project: TProject): TSkinTarget[] {
	const pieces = new Map(project.track.pieces.map((piece) => [piece.id, piece]));
	return project.film.skins
		.filter((entry) => {
			if (!isSkinChange(entry.skin)) return false;
			const piece = entry.target.kind === 'piece' ? pieces.get(entry.target.id) : undefined;
			return piece == null || !isColumnLook(project, piece);
		})
		.map((entry) => entry.target);
}

/** How many changes the project makes over its theme: bodies and Groups with a skin of their own, and each Wall, Key Light and Image value set on the layer */
export function handChangeCount(project: TProject): number {
	const { wall, lights, image } = project.film;
	// The Wall's label color is Track's, like a piece's, so it isn't a change over the theme
	const skins = handSkinnedTargets(project).length;
	return skins + Object.keys(wall).filter((name) => name !== 'labelColor').length + Object.keys(lights.key ?? {}).length + Object.keys(image ?? {}).length;
}

/** Clears those changes so the theme shows as it is, as one edit. Added lights and Decor are things added, so they stay. */
export function resetHandChangesCommands(project: TProject): TProjectCommand[] {
	const skins = resetToThemeCommands(project, handSkinnedTargets(project));
	return [...skins, ...wallCommands(project, { kind: null, color: null, backgroundColor: null }), ...resetKeyLightCommands(project), ...imageCommands(project, { exposure: null, bloom: null })];
}

function publicUrl(path: string): string {
	return `/${path}`;
}

/** What a skin change covers: bodies or Groups by target, or every piece of a type (`marble` for the marbles) */
export type TSkinScope = { kind: 'targets'; targets: TSkinTarget[] } | { kind: 'pieceType'; pieceType: string };

/** The targets a scope covers */
export function skinScopeTargets(project: TProject, scope: TSkinScope): TSkinTarget[] {
	if (scope.kind === 'targets') return scope.targets;
	return skinnedOf(project)
		.filter((body) => ('type' in body ? body.type : 'marble') === scope.pieceType)
		.map(targetOf);
}

/** Sets a skin on everything the scope covers, keeping what each has chosen for its properties */
export function skinCommands(project: TProject, scope: TSkinScope, assetId: string): TProjectCommand[] {
	return skinScopeTargets(project, scope).map((target) => setSkinCommand(target, { ...ownSkin(project.film, target), assetId }));
}

/** The piece type most of the pieces have, so a section selected as a range in Layers shows its platforms' skins */
export function commonPieceType(pieces: readonly TSkinned[]): string | null {
	const counts = new Map<string, number>();
	for (const piece of pieces) {
		if ('type' in piece) counts.set(piece.type, (counts.get(piece.type) ?? 0) + 1);
	}
	let best: string | null = null;
	for (const [type, count] of counts) if (best == null || count > (counts.get(best) ?? 0)) best = type;
	return best;
}

/** Counts per piece type, most first: `5 Platforms, 1 Rail` */
export function pieceCountLabel(pieces: readonly TSkinned[]): string {
	const counts = new Map<string, number>();
	for (const piece of pieces) {
		if ('type' in piece) counts.set(piece.type, (counts.get(piece.type) ?? 0) + 1);
	}
	return [...counts]
		.sort((a, b) => b[1] - a[1])
		.map(([type, count]) => countOf(count, getPieceDefinition(type)?.label ?? type))
		.join(', ');
}

/**
 * Notice for a skin applied to a selection with other piece types, or to platforms that keep the skin's color with
 * Color by Note on, where the film alone would not show what happened: `Copper applied to 5 platforms; Rail 1 kept
 * its skin`. Null when the change speaks for itself.
 */
export function skinAppliedMessage(options: { skinLabel: string; pieceType: string; selected: readonly TSkinned[]; keepsSkinColor: boolean }): string | null {
	const { skinLabel, pieceType, selected, keepsSkinColor } = options;
	const pieces = selected.flatMap((piece) => ('type' in piece ? [piece] : []));
	const applied = pieces.filter((piece) => piece.type === pieceType);
	const kept = pieces.filter((piece) => piece.type !== pieceType);
	const isColorKept = keepsSkinColor && pieceType === 'platform';
	if (!applied.length || (!kept.length && !isColorKept)) return null;
	const typeLabel = getPieceDefinition(pieceType)?.label ?? pieceType;
	let message = `${skinLabel} applied to ${countOf(applied.length, typeLabel).toLowerCase()}`;
	if (kept.length > 0) {
		const names = kept.map((piece) => piece.name ?? getPieceDefinition(piece.type)?.label ?? 'Piece');
		message += kept.length === 1 ? `; ${names[0]} kept its skin` : kept.length === 2 ? `; ${names[0]} and ${names[1]} kept their skins` : `; ${kept.length} other pieces kept their skins`;
	}
	if (isColorKept) message += `. ${applied.length === 1 ? 'It keeps' : 'They keep'} ${skinLabel}'s color with Color by Note`;
	return message;
}

function countOf(count: number, label: string): string {
	return `${count} ${label}${count === 1 ? '' : 's'}`;
}

/** Whether a library item can skin a piece type: a skin made for that type, or for any type */
export function itemFitsPieceType(item: TLibraryItem, pieceType: string | null): boolean {
	const manifest = item.manifest;
	if (manifest == null || manifest.role !== 'skin') return false;
	// A skin made for no type in particular fits any piece, but only a marble's own skin fits a marble
	if (pieceType === 'marble') return manifest.pieceType === 'marble';
	return manifest.pieceType == null || pieceType == null || manifest.pieceType === pieceType;
}

// MARK: - Text

/** A new Text's letters: Blender's font, which it draws bold, and no color of its own so it follows the wall */
const DEFAULT_TEXT = { body: 'Text', font: 'Bfont Regular' };

/** A Text Decor, which always has its letters */
export type TTextDecor = TDecor & { text: TDecorText };

/** Where a Text is: on the wall among the pieces, or flat on the screen */
export type TTextPlace = 'wall' | 'screen';

export const textPlaces: readonly { place: TTextPlace; label: string }[] = [
	{ place: 'wall', label: 'On the Wall' },
	{ place: 'screen', label: 'On the Screen' }
];

/**
 * Styles of a Text on the screen: where in the frame it sits and when it shows by default. Blender lays it over the film,
 * so it stays put and sharp while the camera moves.
 */
export const screenTextStyles: readonly { style: TScreenTextStyle; label: string }[] = [
	{ style: 'caption', label: 'Caption' },
	{ style: 'songName', label: 'Song Name' },
	{ style: 'endCard', label: 'End Card' }
];

// Letter heights as a fraction of the frame height, so text reads at phone size: about 115 px of a 1920 px film for a
// Text on the wall, more for the song name and the end card. A caption is a section title like the reference's: smaller,
// bold white with a dark outline at the top of the frame
const TEXT_HEIGHT = 0.06;
const SCREEN_HEIGHT: Record<TScreenTextStyle, number> = { caption: 0.035, songName: 0.07, endCard: 0.08 };
// Seconds each style shows by default, like a title preset in Final Cut or CapCut: a song name opens the film, a
// caption shows from the playhead and an end card closes the film
const STYLE_SECONDS = 3;
// Share of the frame width a Text on the screen may fill, and the width of a letter over its letter height in the bold
// rounded font Blender draws it in (its font size is 1.4 times the letter height, a letter about 0.6 of that)
const SCREEN_TEXT_WIDTH = 0.86;
const LETTER_WIDTH = 0.84;

/** What a new Text or a changed Style reads: the playhead, the film's end, the song's name and the frame's width over its height */
export interface TScreenTextContext {
	playhead: number;
	end: number;
	songName: string | null;
	aspect: number;
}

export function screenTextContext(project: TProject, playhead: number, songName: string | null): TScreenTextContext {
	return { playhead, end: project.length, songName, aspect: project.format.width / project.format.height };
}

/** Height of the film frame on the wall at `time`, through the film camera; a new Text's letter size follows it */
export function frameHeightOnWall(project: TProject, result: TSimulationResult | null, time: number): number {
	const top = previewPointToWall(project, result, time, 0.5, 0);
	const bottom = previewPointToWall(project, result, time, 0.5, 1);
	const height = Math.hypot(top.x - bottom.x, top.y - bottom.y);
	return Number.isFinite(height) && height > 0 ? height : 0.5;
}

/** A new Text on the wall at a point, in a size that reads in the frame and the color that stands apart from the wall */
export function addTextDecorCommands(project: TProject, point: TVec2, options: { frameHeight: number; body?: string }): { commands: TProjectCommand[]; decorId: string; decor: TTextDecor } {
	const body = options.body ?? DEFAULT_TEXT.body;
	const decor: TTextDecor = {
		...newDecor({ source: TEXT_DECOR_SOURCE, label: body }, point, project.film.decor.map((item) => item.name)),
		name: body,
		text: { ...DEFAULT_TEXT, body, size: textSize(options.frameHeight) }
	};
	return { commands: setDecorList([...project.film.decor, decor]), decorId: decor.id, decor };
}

/** A new Text on the screen in a style, with the style's default timing and a size that fits the frame */
export function addScreenTextCommands(project: TProject, style: TScreenTextStyle, context: TScreenTextContext, options: { body?: string } = {}): { commands: TProjectCommand[]; decorId: string; decor: TTextDecor } {
	const body = options.body ?? (style === 'songName' && context.songName != null ? context.songName : DEFAULT_TEXT.body);
	const decor: TTextDecor = {
		...newDecor({ source: TEXT_DECOR_SOURCE, label: body }, { x: 0, y: 0 }, project.film.decor.map((item) => item.name)),
		name: body,
		text: { ...DEFAULT_TEXT, body, size: screenTextSize(style, body, context.aspect), screen: { style } },
		...screenStyleTiming(style, context)
	};
	return { commands: setDecorList([...project.film.decor, decor]), decorId: decor.id, decor };
}

/**
 * Default In and Out of a style, absent for the start and the end of the film: Song Name the first 3 s, Caption 3 s
 * from the playhead and End Card the last 3 s
 */
export function screenStyleTiming(style: TScreenTextStyle, context: Pick<TScreenTextContext, 'playhead' | 'end'>): { in?: number; out?: number } {
	const { end } = context;
	if (end <= STYLE_SECONDS) return {};
	if (style === 'songName') return { out: STYLE_SECONDS };
	if (style === 'endCard') return { in: roundTime(end - STYLE_SECONDS) };
	const start = roundTime(Math.min(Math.max(0, context.playhead), end - STYLE_SECONDS));
	const out = roundTime(start + STYLE_SECONDS);
	return { ...(start > 0 ? { in: start } : {}), ...(out < end ? { out } : {}) };
}

/**
 * The Text in another place. Onto the screen it becomes a Caption with the caption's size and, while it shows the whole
 * film, its timing, and stops moving with anything. Onto the wall it stands at `wall.point` in a size that reads in the
 * frame there, and keeps when it shows.
 */
export function withTextPlace(decor: TTextDecor, place: TTextPlace, context: TScreenTextContext, wall: { point: TVec2; frameHeight: number }): TTextDecor {
	if ((decor.text.screen != null) === (place === 'screen')) return decor;
	if (place === 'screen') {
		const { follows: _follows, ...rest } = decor;
		const timing = decor.in == null && decor.out == null ? screenStyleTiming('caption', context) : {};
		return { ...rest, position: { x: 0, y: 0 }, scale: 1, rotation: 0, text: { ...decor.text, size: screenTextSize('caption', decor.text.body, context.aspect), screen: { style: 'caption' } }, ...timing };
	}
	const { screen: _screen, ...text } = decor.text;
	return { ...decor, position: { x: wall.point.x, y: wall.point.y }, text: { ...text, size: textSize(wall.frameHeight) } };
}

/**
 * The Text on the screen in another style with that style's size and default timing. The timing follows the new style
 * while it is still the old style's default or the whole film; times set by hand, and times at a note or a Marker, stay.
 * A Song Name reads the song's name while the text is still the default, and a Text shrinks to fit the frame width.
 */
export function withScreenStyle(decor: TTextDecor, style: TScreenTextStyle, context: TScreenTextContext): TTextDecor {
	const screen = decor.text.screen;
	if (screen == null) return decor;
	const { in: start, out, ...rest } = decor;
	const body = style === 'songName' && decor.text.body === DEFAULT_TEXT.body && context.songName != null ? context.songName : decor.text.body;
	const timing = hasStyleTiming(decor, screen.style, context) ? screenStyleTiming(style, context) : { in: start, out };
	const next: TTextDecor = { ...rest, name: body, text: { ...decor.text, body, size: screenTextSize(style, body, context.aspect), screen: { ...screen, style } } };
	if (timing.in != null) next.in = timing.in;
	if (timing.out != null) next.out = timing.out;
	return next;
}

/** Whether a Text's In and Out are still what its style gave it, or the whole film */
function hasStyleTiming(decor: Pick<TDecor, 'in' | 'out'>, style: TScreenTextStyle, context: Pick<TScreenTextContext, 'playhead' | 'end'>): boolean {
	if (decor.in == null && decor.out == null) return true;
	if (isTimeAnchor(decor.in) || isTimeAnchor(decor.out)) return false;
	if (style === 'caption') {
		// A caption's default starts at the playhead it was made at, so any 3 s span counts
		const length = Math.min(context.end, decor.out ?? context.end) - Math.max(0, decor.in ?? 0);
		return Math.abs(length - STYLE_SECONDS) < 0.005;
	}
	const timing = screenStyleTiming(style, context);
	return sameTime(decor.in, timing.in) && sameTime(decor.out, timing.out);
}

function sameTime(a: number | undefined, b: number | undefined): boolean {
	return a == null || b == null ? a === b : Math.abs(a - b) < 0.005;
}

/** Letter height of a Text on the screen as a share of the frame height: the style's, smaller when the text would not fit */
function screenTextSize(style: TScreenTextStyle, text: string, aspect: number): number {
	const fit = (SCREEN_TEXT_WIDTH * aspect) / (Math.max(1, text.length) * LETTER_WIDTH);
	// Rounded down to a tenth of a percent, at least 2 % of the frame height
	return Math.max(0.02, Math.floor(Math.min(SCREEN_HEIGHT[style], fit) * 1000) / 1000);
}

function roundTime(time: number): number {
	return Math.round(time * 100) / 100;
}

/** A Text's letter height on the wall in meters, rounded to half a centimeter, between 1 cm and 50 cm like the Size field */
export function textSize(frameHeight: number): number {
	return Math.min(0.5, Math.max(0.01, Math.round((TEXT_HEIGHT * frameHeight) / 0.005) * 0.005));
}

/**
 * Wall point under a click on the preview, in 0..1 image coordinates, through the film's follow camera at `time`.
 * Without a camera track it approximates the film camera as a front view of the frame band centered on the marble
 * at the playhead; the inspector refines the position.
 */
export function previewPointToWall(
	project: TProject,
	result: TSimulationResult | null,
	time: number,
	u: number,
	v: number
): TVec2 {
	const camera = result != null ? filmCamera(project, result).track : null;
	const point = camera != null ? imageToWall(sampleCameraTrack(camera, time), project.format.width / project.format.height, u, v) : null;
	if (point != null) return point;
	const band = stageBand(project);
	const marble = project.marbles[0];
	const track = result?.marbles.find((item) => item.marbleId === marble?.id);
	const focus = (track == null ? null : trajectoryAt(track.samples, time, gravityOf(project))?.position) ?? marble?.start.position ?? { x: band.centerX, y: 0 };
	const width = band.halfWidth * 2;
	const height = width * (project.format.height / project.format.width);
	return { x: band.centerX + (u - 0.5) * width, y: focus.y - (v - 0.5) * height };
}

/** Edits read the latest project, so the commands of a drag fold onto what the drag already changed */
export function requireProject(cx: StudioCx): TProject {
	return cx.project as TProject;
}
