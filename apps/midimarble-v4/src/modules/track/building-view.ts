import { fitBounds, worldToScreen, type TBounds, type TPadding, type TView, type TViewport } from '@/modules/scene';
import type { TVec2 } from '@/modules/project';
import { platformDefinition } from '@/modules/simulation';

// Keeps framed content clear of the corner controls and the contextual bar, with a margin above and below
export const canvasPadding: TPadding = { top: 56, right: 56, bottom: 96, left: 56 };

/** How far from the middle a lean may put what's asked about, as a share of half the padded canvas */
const LEAN_REACH = 0.7;

/** How long a default platform has to be on screen, in CSS pixels, for the work to read: its tilt and the marble on it */
const READABLE_PLATFORM_PX = 28;

/**
 * The least building zooms out to so more of the track stays in view: 25 px, where a tilt still reads at 1024. A whole
 * selection too big for it stays here on part of it; Zoom to Selection shows all of it
 */
const LEAST_PLATFORM_PX = 25;

/** Zooms in CSS pixels per meter */
export interface TBuildingScales {
	/** A default platform `READABLE_PLATFORM_PX` long */
	readable: number;
	/** A default platform `LEAST_PLATFORM_PX` long */
	least: number;
}

const PLATFORM_LENGTH = platformDefinition.params['length']?.default ?? 0.03;

/** The readable zooms: every view that has to read, opening, framing and following a build, keeps between them */
export const READABLE_SCALES: TBuildingScales = { readable: READABLE_PLATFORM_PX / PLATFORM_LENGTH, least: LEAST_PLATFORM_PX / PLATFORM_LENGTH };

/** `scale` brought into the readable zooms */
export function readableScale(scale: number, scales = READABLE_SCALES): number {
	return Math.min(scales.readable, Math.max(scales.least, scale));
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
	/** The whole selection's pieces and notes, each whole: one too big to read whole opens on as many as fit */
	parts?: readonly TBounds[];
	/** With `parts`, opens on the topmost part, as a track opens on its release, rather than where the most parts show */
	isFromTop?: boolean;
}

export interface TBuildingView {
	/** Where to go, or null to stay */
	view: TView | null;
}

export function boundsAround(point: TVec2, margin: number): TBounds {
	return { minX: point.x - margin, minY: point.y - margin, maxX: point.x + margin, maxY: point.y + margin };
}

export function unionBounds(a: TBounds, b: TBounds): TBounds {
	return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

/** Whether `bounds` fits inside the padded canvas at this zoom */
export function fitsAt(bounds: TBounds, scale: number, viewport: TViewport, padding = canvasPadding): boolean {
	const { top, right, bottom, left } = padding;
	return (bounds.maxX - bounds.minX) * scale <= viewport.width - left - right && (bounds.maxY - bounds.minY) * scale <= viewport.height - top - bottom;
}

/** Whether `bounds` lies inside the padded canvas, clear of the corner group and the bar */
export function isInFrame(view: TView, viewport: TViewport, bounds: TBounds, padding = canvasPadding): boolean {
	const { top, right, bottom, left } = padding;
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

/** Whether `view` is within 2 % of `scale`: close enough to keep its own zoom rather than move for so little */
export function isAtZoom(view: TView, scale: number): boolean {
	return Math.abs(scale - view.scale) < scale * 0.02;
}

/** The view center that puts `bounds` in the middle of the padded canvas at this zoom */
export function centerAt(bounds: TBounds, scale: number, padding = canvasPadding): TVec2 {
	const { top, right, bottom, left } = padding;
	return { x: (bounds.minX + bounds.maxX) / 2 - (left - right) / 2 / scale, y: (bounds.minY + bounds.maxY) / 2 - (bottom - top) / 2 / scale };
}

/**
 * Building's view, like Figma's Zoom to Selection and Blender's Frame Selected but steadier: `core` always whole, then
 * the nearest of what's ahead and behind, then more of each side nearest first, as far as a readable zoom allows, and
 * centered on what's framed so the track keeps a margin above and the next pieces one above the bar. It zooms in when
 * the wall is too small to read, out only as far as `least`, and otherwise pans. A whole selection fits whole down to
 * `least`, centered; past that it stays there on the stretch of it that shows the most parts whole, centered when that
 * stretch runs to its end, else its top just under the corner group with what follows below, and Zoom to Selection
 * (⇧2) shows all of it; a track opening from its top starts just under the corner group. A Pattern is no exception: a framed
 * selection keeps a default platform at `least` or more. `padding` is what stays clear: the corner group and the bar, and
 * more at the bottom while a report stands above the bar
 */
export function buildingView(view: TView, viewport: TViewport, frame: TBuildingFrame, scales: TBuildingScales, padding = canvasPadding): TBuildingView {
	const { core, behind, ahead, extra, isWhole } = frame;
	const { readable, least } = scales;
	const fitScale = (bounds: TBounds): number => fitBounds(bounds, viewport, padding).scale;
	const fits = (bounds: TBounds, at: number): boolean => fitsAt(bounds, at, viewport, padding);
	const union = (items: readonly (TBounds | undefined)[]): TBounds => items.reduce<TBounds>((all, item) => (item == null ? all : unionBounds(all, item)), core);
	const all = union([...behind, ...ahead, ...extra]);
	const stay = (scale: number, bounds: TBounds): boolean => isAtZoom(view, scale) && isInFrame(view, viewport, bounds, padding);
	// A whole selection that fits comes to the middle, as Figma's ⇧2 centers it, unless it's there already
	const centered = (scale: number, bounds: TBounds): TBuildingView => {
		const center = centerAt(bounds, scale, padding);
		const isThere = isAtZoom(view, scale) && Math.hypot(center.x - view.center.x, center.y - view.center.y) * scale < 12;
		return { view: isThere ? null : { scale, center } };
	};
	// A view that still reads keeps its zoom; one too small comes in to readable, and closer only to fit all of it
	let scale = Math.min(view.scale >= least ? view.scale : readable, Math.max(readable, fitScale(all)));
	if (isWhole && fits(core, scale)) return centered(scale, core);
	if (!fits(core, scale)) {
		const fit = fitScale(core);
		if (fit >= least) {
			// Selected whole, it shows whole with a margin, like Figma's ⇧2
			if (isWhole) return centered(fit, core);
			scale = Math.min(scale, fit);
		} else {
			// Too big to read whole: at the least that reads, its top just under the corner group, as the run goes down from there
			const { top, right, bottom, left } = padding;
			const height = (viewport.height - top - bottom) / least;
			const width = (viewport.width - left - right) / least;
			const opening = frame.parts?.length ? openingOf(frame.parts, width, height, top / least, frame.isFromTop === true) : null;
			const start = opening?.start ?? { minX: Math.max(core.minX, (core.minX + core.maxX) / 2 - width / 2), maxX: Math.min(core.maxX, (core.minX + core.maxX) / 2 + width / 2), minY: Math.max(core.minY, core.maxY - height), maxY: core.maxY };
			// Every part shows whole, only the margins round its dots didn't fit: it's whole, centered, with nothing more to show
			if (opening?.isAll === true) return centered(least, start);
			// A stretch that runs to the selection's end has nothing of it below, so it sits in the middle like ⇧2's; one with
			// more below keeps its top under the corner group so the rest follows below
			if (frame.isFromTop !== true && opening?.isToEnd === true) return centered(least, start);
			if (stay(least, start)) return { view: null };
			return { view: { scale: least, center: { x: centerAt(start, least, padding).x, y: start.maxY - (viewport.height / 2 - top) / least } } };
		}
	}
	// The nearest piece on each side is worth zooming out for, down to the least that reads
	const nearest = union([behind[0], ahead[0]]);
	if (!fits(nearest, scale)) scale = Math.max(least, Math.min(scale, fitScale(nearest)));
	if (isAtZoom(view, scale)) scale = view.scale;
	// Then each side nearest first, ahead before behind, until one doesn't fit; what's beyond on that side stays off
	const sides = [[...ahead], [...behind]];
	let placing: TPlacing = { held: core, ahead: null };
	for (let step = 0; sides.some((side) => side.length > 0); step++) {
		const side = sides[step % 2] ?? [];
		const item = side.shift();
		if (item == null) continue;
		const next = step % 2 === 0 ? { ...placing, ahead: placing.ahead == null ? item : unionBounds(placing.ahead, item) } : { ...placing, held: unionBounds(placing.held, item) };
		if (placeAt(next, scale, viewport, padding) != null) placing = next;
		else side.length = 0;
	}
	for (const item of extra) {
		const next = { ...placing, held: unionBounds(placing.held, item) };
		if (placeAt(next, scale, viewport, padding) != null) placing = next;
	}
	const range = placeAt(placing, scale, viewport, padding);
	const bounds = placing.ahead != null ? unionBounds(placing.held, placing.ahead) : placing.held;
	const middle = centerAt(bounds, scale, padding);
	const center = { x: middle.x, y: range != null ? (range.low + range.high) / 2 : middle.y };
	const isSameScale = isAtZoom(view, scale);
	// Steady: a view at this zoom whose height is in range and whose width shows it all stays where it is
	const isWide = isInFrame(view, viewport, { ...bounds, minY: view.center.y, maxY: view.center.y }, padding);
	if (isSameScale && range != null && view.center.y >= range.low && view.center.y <= range.high && isWide) return { view: null };
	return { view: { scale: isSameScale ? view.scale : scale, center } };
}

/** CSS pixels a piece near the bottom edge keeps from it when it shows */
const BOTTOM_EDGE_MARGIN = 8;
/** World meters an edge may miss a piece by and still count as clear of it */
const EPSILON = 1e-6;

/**
 * `view` moved up or down by the least that leaves no piece cut where the view settles, as Figma's ⇧2 and Blender's
 * Frame Selected never leave one half on screen: each piece is whole, below the top margin under the corner group and
 * above the bottom edge, or out of view. `kept`, what was framed, stays inside the padded canvas when it was; a piece
 * too tall to show whole doesn't count. With no such move, the one that cuts the fewest, and the view as it is on a tie
 */
export function uncutView(view: TView, viewport: TViewport, pieces: readonly TBounds[], kept: TBounds | null): TView {
	const { scale, center } = view;
	const half = viewport.height / 2 / scale;
	const halfWidth = viewport.width / 2 / scale;
	const top = canvasPadding.top / scale;
	const bottom = BOTTOM_EDGE_MARGIN / scale;
	const room = 2 * half - top - bottom;
	const across = pieces.filter((item) => item.maxX > center.x - halfWidth && item.minX < center.x + halfWidth && item.maxY - item.minY <= room);
	const cutAt = (y: number): number => across.filter((item) => item.maxY > y - half + EPSILON && item.minY < y + half - EPSILON && (item.maxY > y + half - top + EPSILON || item.minY < y - half + bottom - EPSILON)).length;
	if (cutAt(center.y) === 0) return view;
	const isKept = kept != null && isInFrame(view, viewport, kept);
	const keeps = (y: number): boolean => !isKept || isInFrame({ scale, center: { x: center.x, y } }, viewport, kept);
	// Where each piece just leaves or just comes whole at either edge, nearest first, no further than a third of the view
	const ys = across.flatMap((item) => [item.minY - half, item.maxY + top - half, item.maxY + half, item.minY - bottom + half]).filter((y) => Math.abs(y - center.y) <= (2 * half) / 3);
	ys.sort((a, b) => Math.abs(a - center.y) - Math.abs(b - center.y));
	let best = { y: center.y, cut: cutAt(center.y) };
	for (const y of ys) {
		if (!keeps(y)) continue;
		const cut = cutAt(y);
		if (cut < best.cut) best = { y, cut };
		if (cut === 0) break;
	}
	return best.y === center.y ? view : { scale, center: { x: center.x, y: best.y } };
}

/** The share of the padded canvas's height the pieces just built may take, so the next ones have room below them */
const CATCH_SHARE = 0.6;

/**
 * Following a build, like Logic's Catch Playhead while recording: nothing moves while the newest piece is in frame, so
 * the wall glides only now and then. Once it leaves, the view pages on to the newest piece with as many of the ones
 * built just before it as fit in the upper part, so the next pieces land in the room below. `recent` is in build order,
 * newest last; `others` are the track's other pieces, which stay clear of the top band too. A zoom that reads stays; one
 * that doesn't comes to `readable`. Where it settles no piece shows cut at the edges (`uncutView`)
 */
export function catchUpView(view: TView, viewport: TViewport, recent: readonly TBounds[], scales: TBuildingScales, others: readonly TBounds[] = []): TView | null {
	const newest = recent[recent.length - 1];
	if (newest == null || isInFrame(view, viewport, newest)) return null;
	const scale = view.scale >= scales.least && view.scale <= scales.readable * 1.5 ? view.scale : scales.readable;
	const { top, right, bottom, left } = canvasPadding;
	const height = ((viewport.height - top - bottom) * CATCH_SHARE) / scale;
	const width = (viewport.width - left - right) / scale;
	const fits = (bounds: TBounds): boolean => bounds.maxX - bounds.minX <= width && bounds.maxY - bounds.minY <= height;
	let framed = newest;
	for (const item of recent.slice(0, -1).reverse()) {
		const next = unionBounds(framed, item);
		if (!fits(next)) break;
		framed = next;
	}
	// What was just built sits under the top margin; one piece too tall for that is centered instead
	const y = fits(framed) ? framed.maxY - (viewport.height / 2 - top) / scale : centerAt(framed, scale).y;
	const earlier = [...recent.slice(0, -1), ...others];
	const caught = { scale, center: { x: centerAt(framed, scale).x, y: clearOfTop(y, framed, newest, earlier, viewport.height / 2 / scale, { top: top / scale, bottom: NEXT_PIECES_BOTTOM / scale }) } };
	return uncutView(caught, viewport, [...recent, ...others], newest);
}

/**
 * A view height that leaves no piece but the newest in the band above the top margin, where it would be cut by the top
 * edge or sit under the corner group: such pieces go off above the edge while all that's framed stays under the margin;
 * or else show whole under it while the newest stays `margins.bottom` above the bottom edge; or else go off above while
 * the newest alone stays under the margin; otherwise `y`. `half` and the margins are in world units
 */
function clearOfTop(y: number, framed: TBounds, newest: TBounds, pieces: readonly TBounds[], half: number, margins: { top: number; bottom: number }): number {
	const inBand = (edge: number): TBounds[] => pieces.filter((item) => item.minY < edge - 1e-9 && item.maxY > edge - margins.top + 1e-9);
	if (inBand(y + half).length === 0) return y;
	// Off above: the edge comes down to the lowest piece's bottom in the band, and again for any the new band holds
	const offAbove = (kept: TBounds): number | null => {
		let edge = y + half;
		for (let cut = inBand(edge); cut.length > 0 && edge - margins.top >= kept.maxY; cut = inBand(edge)) edge = Math.min(...cut.map((item) => item.minY));
		return edge - margins.top >= kept.maxY && inBand(edge).length === 0 ? edge - half : null;
	};
	// Whole: the edge goes up past the highest piece in the band, and again, while the newest stays above the bar
	const whole = (): number | null => {
		let edge = y + half;
		for (let cut = inBand(edge); cut.length > 0 && edge - 2 * half + margins.bottom <= newest.minY; cut = inBand(edge)) edge = Math.max(...cut.map((item) => item.maxY)) + margins.top;
		return edge - 2 * half + margins.bottom <= newest.minY && inBand(edge).length === 0 ? edge - half : null;
	};
	return offAbove(framed) ?? whole() ?? offAbove(newest) ?? y;
}

/**
 * The opening of a selection too big to read whole: of its parts from the top down, the run that fits whole in `width` by
 * `height` with the most parts, the first such run on a tie, or with `isFromTop` the one from the top. A long fall after
 * the first piece doesn't leave the opening on that piece alone while the rest of the selection reads together below it.
 * A run opens only where what's above it ends at least `above` higher, so no earlier part sits cut under the corner group
 */
function openingOf(parts: readonly TBounds[], width: number, height: number, above: number, isFromTop: boolean): { start: TBounds; isAll: boolean; isToEnd: boolean } | null {
	const sorted = [...parts].sort((a, b) => b.maxY - a.maxY);
	let best: { start: TBounds; count: number; isToEnd: boolean } | null = null;
	for (let from = 0; from < (isFromTop ? 1 : sorted.length); from++) {
		const top = (sorted[from] as TBounds).maxY;
		if (sorted.slice(0, from).some((part) => part.maxY > top && part.minY < top + above)) continue;
		let start = sorted[from] as TBounds;
		let count = 1;
		for (const part of sorted.slice(from + 1)) {
			const next = unionBounds(start, part);
			if (next.maxY - next.minY > height || next.maxX - next.minX > width) break;
			start = next;
			count++;
		}
		if (best == null || count > best.count) best = { start, count, isToEnd: from + count >= sorted.length };
		if (from + count >= sorted.length) break;
	}
	return best == null ? null : { start: best.start, isAll: best.count === sorted.length, isToEnd: best.isToEnd };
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
function placeAt(placing: TPlacing, scale: number, viewport: TViewport, padding: TPadding): { low: number; high: number } | null {
	const { top, bottom, left, right } = padding;
	const all = placing.ahead != null ? unionBounds(placing.held, placing.ahead) : placing.held;
	if ((all.maxX - all.minX) * scale > viewport.width - left - right) return null;
	const half = viewport.height / 2;
	// A center at least this high keeps the tops below the top margin; at most this high keeps the bottoms above theirs
	const low = all.maxY - (half - top) / scale;
	const high = Math.min(placing.held.minY + (half - bottom) / scale, placing.ahead != null ? placing.ahead.minY + (half - NEXT_PIECES_BOTTOM) / scale : Infinity);
	return low <= high ? { low, high } : null;
}
