import type { TLibraryItem } from '@/modules/scene';
import { createId, TEXT_DECOR_SOURCE, type TDecor, type TDecorText, type TProject, type TProjectCommand, type TSkin, type TVec2, type TTitle } from '@/modules/project';
import { sampleCameraTrack, filmCamera } from '@/modules/camera';
import { getPieceDefinition, gravityOf, trajectoryAt, type TSimulationResult } from '@/modules/simulation';
import { imageToWall } from './image-to-wall';
import { BUILT_IN_THEMES, newDecor, resolveTheme, resetKeyLightCommands, setDecorList, wallCommands, skinCommand, skinnedOf, type TSkinElement, type TSkinned, stageBand } from '@/modules/scene';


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
 * Sets a built-in skin on the target pieces in one edit, keeping their property overrides: the theme's own skin clears
 * their skin instead, so they follow the theme again
 */
export function builtInSkinCommands(project: TProject, target: TSkinTarget, skinId: string): TProjectCommand[] {
	const element = skinId.split(':')[0] as TSkinElement;
	const skinnedIds = skinTargetIds(project, target);
	const commands = resolveTheme(project.film).parts[element]?.skin !== skinId ? skinCommands(project, target, skinId) : followThemeSkinCommands(project, skinnedIds);
	return commands;
}

/** The pieces show the theme's skin again and keep their property overrides */
export function followThemeSkinCommands(project: TProject, skinnedIds: readonly string[]): TProjectCommand[] {
	return skinnedOf(project).flatMap((piece) => {
		const skin = piece.skin;
		if (skin == null || !skinnedIds.includes(piece.id)) return [];
		const { assetId: _assetId, ...rest } = skin;
		return [skinValueCommand(piece, rest)];
	});
}

/** Sets or removes a skin: one that says nothing but its link goes away */
function skinValueCommand(piece: TSkinned, skin: TSkin): TProjectCommand {
	const isEmpty = Object.entries(skin).every(([name, value]) => name === 'link' || value == null);
	return skinCommand(piece, isEmpty ? null : skin);
}

/** The skin properties the inspector edits, with null removing an override so the theme's value shows again */
export type TSkinPropertyPatch = { [K in 'colorSource' | 'onHit' | 'glowColor' | 'variant']?: TSkin[K] | null } & { property?: { name: string; value: number | string | null } };

/**
 * Changes skin properties on the target pieces, as one edit.
 */
export function skinPropertyCommands(project: TProject, skinnedIds: readonly string[], patch: TSkinPropertyPatch): TProjectCommand[] {
	return skinnedOf(project)
		.filter((piece) => skinnedIds.includes(piece.id))
		.flatMap((piece): TProjectCommand[] => {
			const { property, ...fields } = patch;
			const merged: Record<string, unknown> = { ...piece.skin, ...fields };
			if (property != null) {
				const others = Object.entries(piece.skin?.properties ?? {}).filter(([name]) => name !== property.name);
				const entries = property.value != null ? [...others, [property.name, property.value] as const] : others;
				merged['properties'] = entries.length > 0 ? Object.fromEntries(entries) : null;
			}
			const skin = Object.fromEntries(Object.entries(merged).filter(([, value]) => value != null)) as TSkin;
			return [skinValueCommand(piece, skin)];
		});
}

/** Reset to Theme: the pieces lose their own skin and properties, as one edit */
export function resetToThemeCommands(project: TProject, skinnedIds: readonly string[]): TProjectCommand[] {
	return skinnedOf(project)
		.filter((piece) => skinnedIds.includes(piece.id))
		.flatMap((piece): TProjectCommand[] => {
			const skin = piece.skin;
			if (skin == null) return [];
			return [skinCommand(piece, null)];
		});
}

/** The pieces wearing something of their own over the theme */
function handSkinnedIds(project: TProject): string[] {
	return skinnedOf(project)
		.filter((piece) => Object.keys(piece.skin ?? {}).length > 0)
		.map((piece) => piece.id);
}

/** How many changes the project makes over its theme: pieces and marbles with a skin of their own, and each Wall and Key Light value set on the layer */
export function handChangeCount(project: TProject): number {
	const { wall, lights } = project.film;
	// The Wall's label color is Track's, like a piece's, so it isn't a change over the theme
	const skins = handSkinnedIds(project).length;
	// A Pack theme's Wall and Key Light are its look, so they aren't changes over it
	if (project.film.theme.pack != null) return skins;
	return skins + Object.keys(wall).filter((name) => name !== 'labelColor').length + Object.keys(lights.key ?? {}).length;
}

/** Clears those changes so the theme shows as it is, as one edit. Added lights and Decor are things added, so they stay. */
export function resetHandChangesCommands(project: TProject): TProjectCommand[] {
	const skins = resetToThemeCommands(project, handSkinnedIds(project));
	return project.film.theme.pack != null ? skins : [...skins, ...wallCommands(project, { kind: null, color: null, backgroundColor: null }), ...resetKeyLightCommands(project)];
}

function publicUrl(path: string): string {
	return `/${path}`;
}

export type TSkinTarget = { kind: 'pieces'; skinnedIds: string[] } | { kind: 'pieceType'; pieceType: string };

/** Pieces and marbles a skin target covers: the given pieces, or every one of a type (`marble` for the marbles) */
export function skinTargetIds(project: TProject, target: TSkinTarget): string[] {
	return skinTargets(project, target).map((piece) => piece.id);
}

function skinTargets(project: TProject, target: TSkinTarget): TSkinned[] {
	return skinnedOf(project).filter((piece) => (target.kind === 'pieces' ? target.skinnedIds.includes(piece.id) : ('type' in piece ? piece.type : 'marble') === target.pieceType));
}

/** Sets a linked skin on everything targeted, keeping what each has chosen for its properties */
export function skinCommands(project: TProject, target: TSkinTarget, assetId: string): TProjectCommand[] {
	return skinTargets(project, target).map((piece) => skinCommand(piece, { ...piece.skin, assetId }));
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

// MARK: - Text and titles

/** A new Text Decor's letters: Blender's font, which it draws bold, and no color of its own so it follows the wall */
export const DEFAULT_TEXT = { body: 'Text', font: 'Bfont Regular' };

/** A new title's text and font */
export const DEFAULT_TITLE = { text: 'Title', font: 'Bfont Regular' };

export type TTitleStyle = TTitle['style'];

/**
 * Title styles of the Title inspector: Caption, Song Name and End Card sit in the frame, and Blender hangs them from the
 * film camera, so they stay put while the camera moves. Text on the wall is a Text Decor.
 */
export const titleStyles: readonly { style: TTitleStyle; label: string }[] = [
	{ style: 'caption', label: 'Caption' },
	{ style: 'songName', label: 'Song Name' },
	{ style: 'endCard', label: 'End Card' }
];

// Letter heights as a fraction of the frame height, so text reads at phone size: about 115 px of a 1920 px film for a
// Text on the wall, more for the song name and the end card. A caption is a section title like the reference's: smaller,
// bold white with a dark outline at the top of the frame
const TEXT_HEIGHT = 0.06;
const TITLE_HEIGHT: Record<TTitleStyle, number> = { caption: 0.035, songName: 0.07, endCard: 0.08 };
// Seconds each style shows by default, like a title preset in Final Cut or CapCut: a song name opens the film, a
// caption shows from the playhead and an end card closes the film
const STYLE_SECONDS = 3;
// Share of the frame width a screen title may fill, and the width of a letter over its letter height in the bold
// rounded font the encoder draws with (`SCREEN_TITLE_FONT_SCALE` 1.4 times about 0.6 of the font size)
const SCREEN_TITLE_WIDTH = 0.86;
const LETTER_WIDTH = 0.84;

/** Height of the film frame on the wall at `time`, through the film camera; a new Text's letter size follows it */
export function frameHeightOnWall(project: TProject, result: TSimulationResult | null, time: number): number {
	const top = previewPointToWall(project, result, time, 0.5, 0);
	const bottom = previewPointToWall(project, result, time, 0.5, 1);
	const height = Math.hypot(top.x - bottom.x, top.y - bottom.y);
	return Number.isFinite(height) && height > 0 ? height : 0.5;
}

/** A new Text Decor at a wall point, in a size that reads in the frame and the color that stands apart from the wall */
export function addTextDecorCommands(project: TProject, point: TVec2, options: { frameHeight: number; body?: string }): { commands: TProjectCommand[]; decorId: string; decor: TDecor & { text: TDecorText } } {
	const body = options.body ?? DEFAULT_TEXT.body;
	const decor: TDecor & { text: TDecorText } = {
		...newDecor({ source: TEXT_DECOR_SOURCE, label: body }, point, project.film.decor.map((item) => item.name)),
		name: body,
		text: { ...DEFAULT_TEXT, body, size: textSize(options.frameHeight) }
	};
	return { commands: setDecorList([...project.film.decor, decor]), decorId: decor.id, decor };
}

/** A new title in a style, with its default timing and a size that fits the frame */
export function newTitle(style: TTitleStyle, context: { playhead: number; end: number; songName: string | null; aspect: number; text?: string }): TTitle {
	const text = context.text ?? (style === 'songName' && context.songName != null ? context.songName : DEFAULT_TITLE.text);
	return { id: createId('text'), name: text, ...DEFAULT_TITLE, text, style, size: screenTitleSize(style, text, context.aspect), ...titleStyleTiming(style, context) };
}

/**
 * Default In and Out of a style, absent for the start and the end of the film: Song Name the first 3 s, Caption 3 s
 * from the playhead and End Card the last 3 s
 */
export function titleStyleTiming(style: TTitleStyle, context: { playhead: number; end: number }): { in?: number; out?: number } {
	const { end } = context;
	if (end <= STYLE_SECONDS) return {};
	if (style === 'songName') return { out: STYLE_SECONDS };
	if (style === 'endCard') return { in: roundTime(end - STYLE_SECONDS) };
	const start = roundTime(Math.min(Math.max(0, context.playhead), end - STYLE_SECONDS));
	const out = roundTime(start + STYLE_SECONDS);
	return { ...(start > 0 ? { in: start } : {}), ...(out < end ? { out } : {}) };
}

/**
 * The title in another style with that style's size and default timing. The timing follows the new style while it
 * is still the old style's default or the whole film; times set by hand stay. A Song Name reads the song's name
 * while the text is still the default, and a title shrinks to fit the frame width.
 */
export function withTitleStyle(title: TTitle, style: TTitleStyle, context: { playhead: number; end: number; songName: string | null; aspect?: number }): TTitle {
	const { style: previous, in: start, out, ...rest } = title;
	const next: TTitle = { ...rest, style };
	if (style === 'songName' && title.text === DEFAULT_TITLE.text && context.songName != null) next.text = context.songName;
	next.size = screenTitleSize(style, next.text, context.aspect ?? 9 / 16);
	const timing = hasStyleTiming(title, previous, context) ? titleStyleTiming(style, context) : { in: start, out };
	if (timing.in != null) next.in = timing.in;
	if (timing.out != null) next.out = timing.out;
	return next;
}

/** Whether a title's In and Out are still what its style gave it, or the whole film */
function hasStyleTiming(title: TTitle, style: TTitleStyle, context: { playhead: number; end: number }): boolean {
	if (title.in == null && title.out == null) return true;
	if (style === 'caption') {
		// A caption's default starts at the playhead it was made at, so any 3 s span counts
		const length = Math.min(context.end, title.out ?? context.end) - Math.max(0, title.in ?? 0);
		return Math.abs(length - STYLE_SECONDS) < 0.005;
	}
	const timing = titleStyleTiming(style, context);
	return sameTime(title.in, timing.in) && sameTime(title.out, timing.out);
}

function sameTime(a: number | undefined, b: number | undefined): boolean {
	return a == null || b == null ? a === b : Math.abs(a - b) < 0.005;
}

/** Letter height of a title as a share of the frame height: the style's, smaller when the text would not fit */
function screenTitleSize(style: TTitleStyle, text: string, aspect: number): number {
	const fit = (SCREEN_TITLE_WIDTH * aspect) / (Math.max(1, text.length) * LETTER_WIDTH);
	// Rounded down to a tenth of a percent, at least 2 % of the frame height
	return Math.max(0.02, Math.floor(Math.min(TITLE_HEIGHT[style], fit) * 1000) / 1000);
}

function roundTime(time: number): number {
	return Math.round(time * 100) / 100;
}

/** A Text's letter height on the wall in meters, rounded to half a centimeter, between 1 cm and 50 cm like the Size field */
function textSize(frameHeight: number): number {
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
