import { fitBounds, worldToScreen, type TBounds, type TPadding, type TView, type TViewport } from '@/modules/scene';
import type { TVec2 } from '@/modules/project';

// Keeps framed content clear of the corner controls and the contextual bar, with a margin above and below
export const canvasPadding: TPadding = { top: 56, right: 56, bottom: 96, left: 56 };

/** How far from the middle a lean may put what's asked about, as a share of half the padded canvas */
const LEAN_REACH = 0.7;


/** How long a default platform has to be on screen, in CSS pixels, for the work to read: its tilt and the marble on it */
export const READABLE_PLATFORM_PX = 28;

/**
 * The least building zooms out to so more of the track stays in view: 25 px, where a tilt still reads at 1024. A whole
 * selection too big for it stays here on its start and offers Zoom to Selection
 */
export const LEAST_PLATFORM_PX = 25;

export interface TBuildingScales {
	readable: number;
	least: number;
}

export interface TBuildingFrame {
	/** The note, its piece and the hint: always whole */
	core: TBounds;
	/** Where the track comes from, nearest first: each earlier note built with the marble's path from it */
	behind: readonly TBounds[];
	/** Where it goes, nearest first: where the hint sends the marble and the next notes built, with the path to them */
	ahead: readonly TBounds[];
	/** What comes along only when it fits with all the rest, such as the Pattern of a note */
	extra: readonly TBounds[];
	/** Several notes or a Pattern selected whole: fits whole down to `least`, as ⇧2 does */
	isWhole: boolean;
	/** A Pattern selected whole: it always shows whole, however small, as Figma's ⇧2 does with a frame, since its pieces are one thing */
	isPattern?: boolean;
	/** The whole selection's pieces and notes, each whole: one too big to read whole opens on as many as fit */
	parts?: readonly TBounds[];
}

export interface TBuildingView {
	/** Where to go, or null to stay */
	view: TView | null;
	/** With a whole selection too big for `least`, the view that shows it whole: Zoom to Selection */
	whole: TView | null;
}

export function boundsAround(point: TVec2, margin: number): TBounds {
	return { minX: point.x - margin, minY: point.y - margin, maxX: point.x + margin, maxY: point.y + margin };
}

export function unionBounds(a: TBounds, b: TBounds): TBounds {
	return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

/** Whether `bounds` fits inside the padded canvas at this zoom */
export function fitsAt(bounds: TBounds, scale: number, viewport: TViewport): boolean {
	const { top, right, bottom, left } = canvasPadding;
	return (bounds.maxX - bounds.minX) * scale <= viewport.width - left - right && (bounds.maxY - bounds.minY) * scale <= viewport.height - top - bottom;
}

/** Whether `bounds` lies inside the padded canvas, clear of the corner group and the bar */
export function isInFrame(view: TView, viewport: TViewport, bounds: TBounds): boolean {
	const { top, right, bottom, left } = canvasPadding;
	const topLeft = worldToScreen(view, viewport, { x: bounds.minX, y: bounds.maxY });
	const bottomRight = worldToScreen(view, viewport, { x: bounds.maxX, y: bounds.minY });
	return topLeft.x >= left && topLeft.y >= top && bottomRight.x <= viewport.width - right && bottomRight.y <= viewport.height - bottom;
}

/**
 * Where to center when `bounds` is too big for the padded canvas at this zoom: as near its middle as keeps all of `core`
 * inside, as a point bounds
 */
export function leanToward(core: TBounds, bounds: TBounds, scale: number, viewport: TViewport): TBounds {
	const { top, right, bottom, left } = canvasPadding;
	// Not quite to the edge, so a little of what comes before it shows too
	const halfWidth = Math.max(0, ((viewport.width - left - right) / 2 / scale) * LEAN_REACH);
	const halfHeight = Math.max(0, ((viewport.height - top - bottom) / 2 / scale) * LEAN_REACH);
	const clamp = (value: number, low: number, high: number): number => (low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value)));
	const x = clamp((bounds.minX + bounds.maxX) / 2, core.maxX - halfWidth, core.minX + halfWidth);
	const y = clamp((bounds.minY + bounds.maxY) / 2, core.maxY - halfHeight, core.minY + halfHeight);
	return { minX: x, maxX: x, minY: y, maxY: y };
}

/** The view center that puts `bounds` in the middle of the padded canvas at this zoom */
export function centerAt(bounds: TBounds, scale: number): TVec2 {
	const { top, right, bottom, left } = canvasPadding;
	return { x: (bounds.minX + bounds.maxX) / 2 - (left - right) / 2 / scale, y: (bounds.minY + bounds.maxY) / 2 - (bottom - top) / 2 / scale };
}

/**
 * Building's view, like Figma's Zoom to Selection and Blender's Frame Selected but steadier: `core` always whole, then
 * the nearest of what's ahead and behind, then more of each side nearest first, as far as a readable zoom allows, and
 * centered on what's framed so the track keeps a margin above and the next pieces one above the bar. It zooms in when
 * the wall is too small to read, out only as far as `least`, and otherwise pans. A whole selection fits whole down to
 * `least`; past that it stays there on the selection's start, ending at the last part that shows whole, and names the
 * view that would fit it whole. A Pattern selected whole always fits whole
 */
export function buildingView(view: TView, viewport: TViewport, frame: TBuildingFrame, scales: TBuildingScales): TBuildingView {
	const { core, behind, ahead, extra, isWhole } = frame;
	const { readable, least } = scales;
	const fitScale = (bounds: TBounds): number => fitBounds(bounds, viewport, canvasPadding).scale;
	const union = (items: readonly (TBounds | undefined)[]): TBounds => items.reduce<TBounds>((all, item) => (item == null ? all : unionBounds(all, item)), core);
	const all = union([...behind, ...ahead, ...extra]);
	const stay = (scale: number, bounds: TBounds): boolean => Math.abs(scale - view.scale) < scale * 0.02 && isInFrame(view, viewport, bounds);
	const go = (scale: number, bounds: TBounds, whole: TView | null = null): TBuildingView => ({ view: stay(scale, bounds) ? null : { scale, center: centerAt(bounds, scale) }, whole });
	// A view that still reads keeps its zoom; one too small comes in to readable, and closer only to fit all of it
	let scale = Math.min(view.scale >= least ? view.scale : readable, Math.max(readable, fitScale(all)));
	if (!fitsAt(core, scale, viewport)) {
		const fit = fitScale(core);
		if (fit >= least || (isWhole && frame.isPattern === true)) {
			// Selected whole, it shows whole with a margin, like Figma's ⇧2
			if (isWhole) return { view: stay(fit, core) ? null : fitBounds(core, viewport, canvasPadding), whole: null };
			scale = Math.min(scale, fit);
		} else {
			// Too big to read whole: its start at the least that reads, as the run goes down from there
			const { top, right, bottom, left } = canvasPadding;
			const height = (viewport.height - top - bottom) / least;
			const width = (viewport.width - left - right) / least;
			const whole = isWhole ? fitBounds(core, viewport, canvasPadding) : null;
			const opening = frame.parts?.length ? openingOf(frame.parts, width, height) : null;
			if (opening == null) {
				const middle = (core.minX + core.maxX) / 2;
				const start = { minX: Math.max(core.minX, middle - width / 2), maxX: Math.min(core.maxX, middle + width / 2), minY: Math.max(core.minY, core.maxY - height), maxY: core.maxY };
				return go(least, start, whole);
			}
			// Every part shows whole, only the margins round its dots didn't fit: it's whole, centered, with nothing more to show
			if (opening.next == null) return go(least, opening.start);
			// It ends at the last whole piece above the bar: the next one, when the view has room, goes below the wall's edge
			const half = viewport.height / 2;
			const low = opening.start.maxY - (half - top) / least;
			const high = opening.start.minY + (half - bottom) / least;
			const clear = opening.next.maxY + half / least;
			const y = Math.max(low, clear) <= high ? Math.max(low, clear) : high;
			const center = { x: centerAt(opening.start, least).x, y };
			return { view: stay(least, opening.start) ? null : { scale: least, center }, whole };
		}
	}
	// The nearest piece on each side is worth zooming out for, down to the least that reads
	const nearest = union([behind[0], ahead[0]]);
	if (!fitsAt(nearest, scale, viewport)) scale = Math.max(least, Math.min(scale, fitScale(nearest)));
	if (Math.abs(scale - view.scale) < scale * 0.02) scale = view.scale;
	// Then each side nearest first, ahead before behind, until one doesn't fit; what's beyond on that side stays off
	const sides = [[...ahead], [...behind]];
	let placing: TPlacing = { held: core, ahead: null };
	for (let step = 0; sides.some((side) => side.length > 0); step++) {
		const side = sides[step % 2] ?? [];
		const item = side.shift();
		if (item == null) continue;
		const next = step % 2 === 0 ? { ...placing, ahead: placing.ahead == null ? item : unionBounds(placing.ahead, item) } : { ...placing, held: unionBounds(placing.held, item) };
		if (placeAt(next, scale, viewport) != null) placing = next;
		else side.length = 0;
	}
	for (const item of extra) {
		const next = { ...placing, held: unionBounds(placing.held, item) };
		if (placeAt(next, scale, viewport) != null) placing = next;
	}
	const range = placeAt(placing, scale, viewport);
	const bounds = placing.ahead != null ? unionBounds(placing.held, placing.ahead) : placing.held;
	const center = { x: centerAt(bounds, scale).x, y: range != null ? (range.low + range.high) / 2 : centerAt(bounds, scale).y };
	const isSameScale = Math.abs(scale - view.scale) < scale * 0.02;
	// Steady: a view at this zoom whose height is in range and whose width shows it all stays where it is
	const isWide = isInFrame(view, viewport, { ...bounds, minY: view.center.y, maxY: view.center.y });
	if (isSameScale && range != null && view.center.y >= range.low && view.center.y <= range.high && isWide) return { view: null, whole: null };
	return { view: { scale: isSameScale ? view.scale : scale, center }, whole: null };
}

/** The share of the padded canvas's height the pieces just built may take, so the next ones have room below them */
const CATCH_SHARE = 0.6;

/**
 * Following a build, like Logic's Catch Playhead while recording: nothing moves while the newest piece is in frame, so
 * the wall glides only now and then. Once it leaves, the view pages on to the newest piece with as many of the ones
 * built just before it as fit in the upper part, so the next pieces land in the room below. `recent` is in build order,
 * newest last. A zoom that reads stays; one that doesn't comes to `readable`
 */
export function catchUpView(view: TView, viewport: TViewport, recent: readonly TBounds[], scales: TBuildingScales): TView | null {
	const newest = recent[recent.length - 1];
	if (newest == null || isInFrame(view, viewport, newest)) return null;
	const scale = view.scale >= scales.least && view.scale <= scales.readable * 1.5 ? view.scale : scales.readable;
	const { top, right, bottom, left } = canvasPadding;
	const height = ((viewport.height - top - bottom) * CATCH_SHARE) / scale;
	const width = (viewport.width - left - right) / scale;
	const fits = (bounds: TBounds): boolean => bounds.maxX - bounds.minX <= width && bounds.maxY - bounds.minY <= height;
	let framed = newest;
	let index = recent.length - 2;
	for (; index >= 0; index--) {
		const item = recent[index];
		if (item == null) continue;
		const next = unionBounds(framed, item);
		if (!fits(next)) break;
		framed = next;
	}
	// What was just built sits under the top margin; one piece too tall for that is centered instead
	const y = fits(framed) ? framed.maxY - (viewport.height / 2 - top) / scale : centerAt(framed, scale).y;
	return { scale, center: { x: centerAt(framed, scale).x, y: clearOfTop(y, framed, recent.slice(0, Math.max(0, index + 1)), viewport.height / 2 / scale, { top: CLEAR_TOP_PX / scale, bottom: NEXT_PIECES_BOTTOM / scale }) } };
}

/** CSS pixels what was just built keeps from the top edge when an earlier piece is moved off above it */
const CLEAR_TOP_PX = 12;

/**
 * A view height that leaves no earlier piece cut by the top edge: one that would be goes off above it while what's
 * framed keeps `margins.top` below that edge, or else shows whole while the newest stays `margins.bottom` above the
 * bottom edge; otherwise `y`. `half` and the margins are in world units
 */
function clearOfTop(y: number, framed: TBounds, earlier: readonly TBounds[], half: number, margins: { top: number; bottom: number }): number {
	const cutAt = (edge: number): TBounds[] => earlier.filter((item) => item.minY < edge && item.maxY > edge);
	const first = cutAt(y + half);
	if (first.length === 0) return y;
	// Off above: the edge comes down to the lowest cut piece's bottom, and again for any piece that edge cuts
	let edge = y + half;
	for (let cut = first; cut.length > 0 && edge - margins.top >= framed.maxY; cut = cutAt(edge)) edge = Math.min(...cut.map((item) => item.minY));
	if (edge - margins.top >= framed.maxY && cutAt(edge).length === 0) return edge - half;
	// Whole: the edge goes up to the highest cut piece's top, while the newest stays above the bar
	const top = Math.max(...first.map((item) => item.maxY)) + margins.top;
	return cutAt(top).length === 0 && top - 2 * half + margins.bottom <= framed.minY ? top - half : y;
}

/**
 * The opening of a selection too big to read whole: its parts from the top down, as far as they fit whole in `width` by
 * `height`, and the first part that doesn't
 */
function openingOf(parts: readonly TBounds[], width: number, height: number): { start: TBounds; next: TBounds | null } | null {
	const [first, ...rest] = [...parts].sort((a, b) => b.maxY - a.maxY);
	if (first == null) return null;
	let start = first;
	for (const part of rest) {
		const next = unionBounds(start, part);
		if (next.maxY - next.minY > height || next.maxX - next.minX > width) return { start, next: part };
		start = next;
	}
	return { start, next: null };
}

/** What building frames: what has to stay clear of the corner group and the bar with a margin, and the next pieces */
interface TPlacing {
	held: TBounds;
	ahead: TBounds | null;
}

/** CSS pixels the next pieces keep from the canvas's bottom edge: clear of the bar, which is 46 px from it, by 10 */
const NEXT_PIECES_BOTTOM = 56;

/**
 * The view centers, as a range of world heights, that put `held` inside the padded canvas and the next pieces above the
 * bar, which they may come nearer than the selection does; null when no height does, or it's too wide
 */
function placeAt(placing: TPlacing, scale: number, viewport: TViewport): { low: number; high: number } | null {
	const { top, bottom, left, right } = canvasPadding;
	const all = placing.ahead != null ? unionBounds(placing.held, placing.ahead) : placing.held;
	if ((all.maxX - all.minX) * scale > viewport.width - left - right) return null;
	const half = viewport.height / 2;
	// A center at least this high keeps the tops below the top margin; at most this high keeps the bottoms above theirs
	const low = all.maxY - (half - top) / scale;
	const high = Math.min(placing.held.minY + (half - bottom) / scale, placing.ahead != null ? placing.ahead.minY + (half - NEXT_PIECES_BOTTOM) / scale : Infinity);
	return low <= high ? { low, high } : null;
}
