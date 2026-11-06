import type { TBox, TPoint } from './camera';
import { shortMaterialName } from './looks';
import { formatMetres } from './rolls';
import { routeLength } from './routes';
import { NOTE_MIN_ZOOM } from './notes';
import { boxOfNote, boxOfPlacement, type TScene, type TSceneRun } from './scene';

/** What a text measures on screen, in pixels */
export type TMeasure = (text: string, font: 'name' | 'frame' | 'size') => number;

/** Below this zoom a part only keeps its name if it's big enough on screen to hold one */
const NAME_ALL_ZOOM = 0.3;
/** A part at least this wide on screen has room for a name at any zoom */
const NAME_MIN_PIXELS = 40;
export const NAME_LINE = 16;
const NAME_GAP = 2;
/** Narrower than this a name tells nothing */
const NAME_LEAST_WIDTH = 54;
/** A small part's name doesn't repeat this close on screen */
const REPEAT_PIXELS = 260;
/** A name stays above its part where it can. One in the way of a connection still reads, as it lies over the line. */
const WIRE_COST = 2;
/** What each next spot costs, from above the part through below, right and left */
const BELOW_COST = 5;

const MARK_ROOM = 7;

export const FRAME_TAG_HEIGHT = 20;
const FRAME_TAG_INSET = 5;

/** No sizes on connections further out than this. Everything is too close together to read them. */
const SIZE_MIN_ZOOM = 0.18;
/** A size this far out goes only on a good long stretch */
const SIZE_SPARSE_ZOOM = 0.3;
const SIZE_HEIGHT = 13;
const SIZE_REPEAT_PIXELS = 48;
/** Up this close, a connection's length joins its size */
const SIZE_LENGTH_ZOOM = 1.5;

/** A drawn length is always marked as an estimate */
export function runLengthText(run: TSceneRun): string {
	const { length } = run.run;
	if (length.status === 'confirmed' && length.metres != null) {
		return formatMetres(length.metres);
	}
	return `~${formatMetres((length.metres ?? routeLength(run.route) / 1000) + run.run.extraMetres)}`;
}

export interface TPartName {
	id: string;
	/** From the part's top-left, in pixels */
	dx: number;
	dy: number;
	width: number;
	lines: 1 | 2;
	isTiny: boolean;
	/** A connection passes under it, so it needs a ground to read on */
	isOverLine: boolean;
	text: string;
}

export interface TFrameTag {
	id: string;
	dx: number;
	dy: number;
	maxWidth: number;
}

export interface TRunSize {
	id: string;
	text: string;
	x: number;
	y: number;
}

export interface TBoardLayout {
	names: Map<string, TPartName>;
	frames: Map<string, TFrameTag>;
	sizes: TRunSize[];
}

interface TSegment {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

/** The boxes a board's text takes on screen, for anything else that has to keep off it */
export function textBoxesOf(scene: TScene, zoom: number, layout: TBoardLayout): TBox[] {
	const boxes: TBox[] = zoom >= NOTE_MIN_ZOOM ? scene.notes.map(({ note }) => {
		const box = boxOfNote(scene, note);
		return { x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom };
	}) : [];
	for (const { id, frame } of scene.frames) {
		const tag = layout.frames.get(id);
		if (tag != null) {
			boxes.push({ x: frame.x * zoom + tag.dx, y: frame.y * zoom + tag.dy, width: tag.maxWidth, height: FRAME_TAG_HEIGHT });
		}
	}
	for (const item of scene.placements) {
		const name = layout.names.get(item.id);
		if (name != null) {
			const box = boxOfPlacement(scene, item);
			boxes.push({ x: box.x * zoom + name.dx, y: box.y * zoom + name.dy, width: name.width, height: NAME_LINE * name.lines });
		}
	}
	return boxes;
}

function touches(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function isInto(segment: TSegment, box: TBox): boolean {
	return Math.max(segment.x1, segment.x2) > box.x && Math.min(segment.x1, segment.x2) < box.x + box.width && Math.max(segment.y1, segment.y2) > box.y && Math.min(segment.y1, segment.y2) < box.y + box.height;
}

/**
 * Where text goes on the board at a zoom, so it reads at rest: frame titles first, then part names with the biggest parts
 * first, then the size on each connection. Nothing covers a part, a name or a title, and each looks for a spot no connection
 * crosses. It works in screen pixels and only looks at what's near the view.
 */
export function layoutBoard(scene: TScene, zoom: number, view: TBox, measure: TMeasure, marks: TPoint[] = []): TBoardLayout {
	const scaled = (box: TBox): TBox => ({ x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom });
	const near = scaled(view);
	const segments: TSegment[] = [];
	for (const run of scene.runs) {
		const box = scaled(run.box);
		if (!touches({ x: box.x - 1, y: box.y - 1, width: box.width + 2, height: box.height + 2 }, near)) {
			continue;
		}
		for (let index = 0; index < run.drawn.length - 1; index++) {
			const a = run.drawn[index] as TPoint;
			const b = run.drawn[index + 1] as TPoint;
			segments.push({ x1: a.x * zoom, y1: a.y * zoom, x2: b.x * zoom, y2: b.y * zoom });
		}
	}
	const parts = scene.placements.flatMap((item) => {
		const box = scaled(boxOfPlacement(scene, item));
		return touches(box, near) ? [{ item, box }] : [];
	});
	const partBoxes = parts.map((part) => part.box);
	const crossings = (box: TBox): number => segments.reduce((total, segment) => total + (isInto(segment, box) ? 1 : 0), 0);

	const taken: TBox[] = zoom >= NOTE_MIN_ZOOM ? scene.notes.map(({ note }) => scaled(boxOfNote(scene, note))) : [];
	// Marks of checks speak for something, so text leaves them showing
	for (const mark of marks) {
		taken.push({ x: mark.x * zoom - MARK_ROOM, y: mark.y * zoom - MARK_ROOM, width: MARK_ROOM * 2, height: MARK_ROOM * 2 });
	}
	const frames = placeFrameTags(scene, zoom, near, measure, partBoxes, crossings, taken);
	const names = placeNames(parts, zoom, measure, crossings, taken, partBoxes);
	const sizes = placeSizes(scene, zoom, near, measure, taken, partBoxes);
	return { names, frames, sizes };
}

function placeFrameTags(scene: TScene, zoom: number, near: TBox, measure: TMeasure, partBoxes: TBox[], crossings: (box: TBox) => number, taken: TBox[]): Map<string, TFrameTag> {
	const tags = new Map<string, TFrameTag>();
	for (const { id, frame } of scene.frames) {
		const box = { x: frame.x * zoom, y: frame.y * zoom, width: frame.width * zoom, height: frame.height * zoom };
		if (!touches(box, near)) {
			continue;
		}
		// A title may run a little past a small frame, rather than losing its last letters
		const full = measure(frame.name, 'frame') + 12;
		const maxWidth = Math.max(box.width - FRAME_TAG_INSET * 2, Math.min(full, box.width * 1.4), 24);
		const width = Math.min(full, maxWidth);
		let best: { dx: number; dy: number; cost: number } | null = null;
		// Along the frame's top from its left corner, or else just above the frame, where what it holds is out of the way
		const steps = Math.min(Math.floor(Math.max(box.width - width, 0) / (width + 8)), 6);
		const tries = [...Array.from({ length: steps + 1 }, (_, step) => ({ dx: FRAME_TAG_INSET + step * (width + 8), dy: FRAME_TAG_INSET, extra: step * 3 })), { dx: 0, dy: -FRAME_TAG_HEIGHT - 3, extra: 8 }];
		for (const { dx, dy, extra } of tries) {
			const spot = { x: box.x + dx, y: box.y + dy, width, height: FRAME_TAG_HEIGHT };
			const cost = (taken.some((other) => touches(other, spot)) ? 100 : 0) + crossings(spot) + (partBoxes.some((part) => touches(part, spot)) ? 20 : 0) + extra;
			if (best == null || cost < best.cost) {
				best = { dx, dy, cost };
			}
			if (cost === 0) {
				break;
			}
		}
		const dx = best?.dx ?? FRAME_TAG_INSET;
		const dy = best?.dy ?? FRAME_TAG_INSET;
		tags.set(id, { id, dx, dy, maxWidth });
		taken.push({ x: box.x + dx, y: box.y + dy, width, height: FRAME_TAG_HEIGHT });
	}
	return tags;
}

function placeNames(parts: { item: TScene['placements'][number]; box: TBox }[], zoom: number, measure: TMeasure, crossings: (box: TBox) => number, taken: TBox[], partBoxes: TBox[]): Map<string, TPartName> {
	const names = new Map<string, TPartName>();
	const seen = new Map<string, TPoint[]>();
	const byArea = [...parts].sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height || (a.item.id < b.item.id ? -1 : 1));
	for (const { item, box } of byArea) {
		const text = item.placement.label ?? item.definition.name;
		const isSmall = Math.max(box.width, box.height) < NAME_MIN_PIXELS;
		const isFar = zoom < NAME_ALL_ZOOM;
		if (isFar && isSmall) {
			continue;
		}
		const center = { x: box.x + box.width / 2, y: box.y };
		// Small parts repeat a lot, so as on a map, a name doesn't appear right beside itself
		if (isSmall && (seen.get(text) ?? []).some((other) => Math.hypot(other.x - center.x, other.y - center.y) < REPEAT_PIXELS)) {
			continue;
		}
		// Rounding, so a name that fits doesn't lose its last letter
		const full = Math.ceil(measure(text, 'name')) + 10;
		// A name gets its own part's width and half the gap to its neighbours, so close parts can all be named
		const cap = box.width + neighbourGap(box, partBoxes);
		const wide = Math.max(Math.min(Math.max(box.width, 72), cap), NAME_LEAST_WIDTH);
		// A long word can't wrap, so two lines are at least as wide as it is
		const longestWord = Math.max(...text.split(/\s+/).map((word) => measure(word, 'name'))) + 10;
		const twoLines = Math.max(Math.min(Math.ceil(full / 2) + 14, Math.max(box.width, 112), cap), NAME_LEAST_WIDTH, Math.min(longestWord, 96));
		const options: { width: number; lines: 1 | 2 }[] = [];
		if (full <= Math.min(Math.max(box.width, 124), cap)) {
			options.push({ width: full, lines: 1 });
		}
		if (!isFar) {
			if (full > twoLines) {
				options.push({ width: twoLines, lines: 2 });
			}
			if (full > wide) {
				options.push({ width: wide, lines: 1 });
			}
		}
		let best: { option: { width: number; lines: 1 | 2 }; spot: TBox; cost: number; isOverLine: boolean } | null = null;
		options.forEach((option, order) => {
			const height = NAME_LINE * option.lines;
			const x = option.width <= box.width ? box.x : box.x + box.width / 2 - option.width / 2;
			const middle = box.y + box.height / 2 - height / 2;
			const spots = [
				{ x, y: box.y - height - NAME_GAP, width: option.width, height },
				{ x, y: box.y + box.height + NAME_GAP, width: option.width, height },
				{ x: box.x + box.width + NAME_GAP + 2, y: middle, width: option.width, height },
				{ x: box.x - option.width - NAME_GAP - 2, y: middle, width: option.width, height }
			];
			spots.forEach((spot, side) => {
				if (taken.some((other) => touches(other, spot)) || partBoxes.some((part) => part !== box && touches(part, spot))) {
					return;
				}
				const crossed = crossings(spot);
				const cost = crossed * WIRE_COST + order * 2 + side * BELOW_COST;
				if (best == null || cost < best.cost) {
					best = { option, spot, cost, isOverLine: crossed > 0 };
				}
			});
		});
		if (best == null) {
			continue;
		}
		const { option, spot, isOverLine } = best as { option: { width: number; lines: 1 | 2 }; spot: TBox; isOverLine: boolean };
		names.set(item.id, { id: item.id, dx: spot.x - box.x, dy: spot.y - box.y, width: option.width, lines: option.lines, isTiny: isSmall, isOverLine, text });
		taken.push(spot);
		seen.set(text, [...(seen.get(text) ?? []), center]);
	}
	return names;
}

/** How much room this part's name can borrow from either side: half the smaller gap to a part in its row */
function neighbourGap(box: TBox, parts: TBox[]): number {
	let gap = Infinity;
	for (const other of parts) {
		if (other === box || other.y + other.height < box.y - NAME_LINE * 2 || other.y > box.y + NAME_LINE) {
			continue;
		}
		if (other.x >= box.x + box.width) {
			gap = Math.min(gap, other.x - box.x - box.width);
		} else if (other.x + other.width <= box.x) {
			gap = Math.min(gap, box.x - other.x - other.width);
		}
	}
	return gap;
}

function placeSizes(scene: TScene, zoom: number, near: TBox, measure: TMeasure, taken: TBox[], partBoxes: TBox[]): TRunSize[] {
	if (zoom < SIZE_MIN_ZOOM) {
		return [];
	}
	const isSparse = zoom < SIZE_SPARSE_ZOOM;
	const sizes: TRunSize[] = [];
	const seen = new Map<string, TPoint[]>();
	const longestFirst = scene.runs.filter((run) => run.run.materialId != null).map((run) => ({ run, stretches: stretchesOf(run, zoom) })).sort((a, b) => (b.stretches[0]?.length ?? 0) - (a.stretches[0]?.length ?? 0));
	for (const { run, stretches } of longestFirst) {
		const material = run.run.materialId != null ? scene.project.parts[run.run.materialId]?.definition : null;
		if (material == null) {
			continue;
		}
		const short = shortMaterialName(material.name);
		const text = zoom >= SIZE_LENGTH_ZOOM ? `${short}  ${runLengthText(run)}` : short;
		const width = measure(text, 'size') + 8;
		let isPlaced = false;
		for (const stretch of stretches) {
			if (isPlaced || stretch.length < width + 16 || (isSparse && stretch.length < 90)) {
				break;
			}
			for (const along of [0.3, 0.7, 0.5, 0.15, 0.85]) {
				const x = stretch.a.x + (stretch.b.x - stretch.a.x) * along;
				const y = stretch.a.y + (stretch.b.y - stretch.a.y) * along;
				const spot = { x: x - width / 2, y: y - SIZE_HEIGHT / 2, width, height: SIZE_HEIGHT };
				const isRepeat = (seen.get(text) ?? []).some((other) => Math.hypot(other.x - x, other.y - y) < SIZE_REPEAT_PIXELS * (isSparse ? 3 : 1));
				if (!touches(spot, near) || isRepeat || taken.some((other) => touches(other, spot)) || partBoxes.some((part) => touches(part, spot))) {
					continue;
				}
				sizes.push({ id: run.id, text, x, y });
				taken.push(spot);
				seen.set(text, [...(seen.get(text) ?? []), { x, y }]);
				isPlaced = true;
				break;
			}
		}
	}
	return sizes;
}

/** A connection's stretches on screen, longest first */
function stretchesOf(run: TSceneRun, zoom: number): { a: TPoint; b: TPoint; length: number }[] {
	const stretches: { a: TPoint; b: TPoint; length: number }[] = [];
	for (let index = 0; index < run.drawn.length - 1; index++) {
		const a = run.drawn[index] as TPoint;
		const b = run.drawn[index + 1] as TPoint;
		const screenA = { x: a.x * zoom, y: a.y * zoom };
		const screenB = { x: b.x * zoom, y: b.y * zoom };
		stretches.push({ a: screenA, b: screenB, length: Math.hypot(screenB.x - screenA.x, screenB.y - screenA.y) });
	}
	return stretches.sort((one, other) => other.length - one.length);
}

