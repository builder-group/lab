import { formatMoney } from '@/modules/inspector/format';
import type { TBox, TPoint } from './camera';
import { shortMaterialName } from './looks';
import { formatMetres } from './rolls';
import { routeLength } from './routes';
import { anchorOf, boxOfNote, boxOfPlacement, nameGoesBelowPart, noteForm, type TScene, type TScenePlacement, type TSceneRun } from './scene';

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
/** A name on one line takes this much, past the part's own width if its neighbours leave room */
const ONE_LINE_PIXELS = 150;
/** And cut off, this much */
const CUT_PIXELS = 96;
/** A small part's name doesn't repeat this close on screen */
const REPEAT_PIXELS = 260;
/** A middling part's name doesn't repeat right beside itself either, where a row of the same thing would only say it again */
const MIDDLING_PIXELS = 120;
const MIDDLING_REPEAT_PIXELS = 120;
/** What each next spot costs, away from the side a name prefers */
const SIDE_COST = 5;
/** What each shorter way of saying a name costs. A name says all of itself on the far side of a part before it's cut. */
const WHOLE_TWO_LINES_COST = 2;
const SHORT_COST = 6;
const SHORT_TWO_LINES_COST = 7;
const CUT_COST = 16;

export const FRAME_TAG_HEIGHT = 20;
const FRAME_TAG_INSET = 5;

/** Working close, a part says beneath it what it costs. Further out, across the whole board, it would be a field of numbers. */
const PRICE_ZOOM = 0.75;
/** And from here a dashed box's own size leaves room to say why it's dashed */
const SIZE_UNKNOWN_ZOOM = 1;
const UNDER_HEIGHT = 13;
const UNDER_GAP = 3;

/** No sizes on connections further out than this. Everything is too close together to read them. */
const SIZE_MIN_ZOOM = 0.18;
/** A size this far out goes only on a good long stretch */
const SIZE_SPARSE_ZOOM = 0.3;
const SIZE_HEIGHT = 13;
const SIZE_REPEAT_PIXELS = 64;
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
	/** Says less than the part's whole name, so a hover says the rest */
	isShortened: boolean;
}

/** What's beneath a part: its price, and that its size isn't known */
export interface TPartUnder {
	id: string;
	dy: number;
	price: string | null;
	isSizeUnknown: boolean;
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

export interface TBoardText {
	/** Notes showing as a mark that a frame's title covers. A title says more, and the mark shows closer in. */
	notesUnderTitles: Set<string>;
	names: Map<string, TPartName>;
	unders: Map<string, TPartUnder>;
	frames: Map<string, TFrameTag>;
	taken: BoxGrid;
	parts: BoxGrid;
}

export interface TBoardLayout extends TBoardText {
	sizes: TRunSize[];
}

/** Boxes on screen, found by where they are, as one layout asks thousands of times what's already there */
export class BoxGrid {
	private readonly cells = new Map<number, TBox[]>();

	private keys(box: TBox): number[] {
		const keys: number[] = [];
		for (let column = Math.floor(box.x / GRID_CELL); column <= Math.floor((box.x + box.width) / GRID_CELL); column++) {
			for (let row = Math.floor(box.y / GRID_CELL); row <= Math.floor((box.y + box.height) / GRID_CELL); row++) {
				keys.push(column * 65536 + row);
			}
		}
		return keys;
	}

	add(box: TBox): void {
		for (const key of this.keys(box)) {
			const cell = this.cells.get(key);
			if (cell != null) {
				cell.push(box);
			} else {
				this.cells.set(key, [box]);
			}
		}
	}

	hits(box: TBox, except?: TBox): boolean {
		for (const key of this.keys(box)) {
			for (const other of this.cells.get(key) ?? []) {
				if (other !== except && touches(other, box)) {
					return true;
				}
			}
		}
		return false;
	}
}

const GRID_CELL = 256;

/** The boxes a board's text takes on screen, for anything else that has to keep off it */
export function textBoxesOf(scene: TScene, zoom: number, layout: TBoardText): TBox[] {
	const boxes: TBox[] = scene.notes.flatMap(({ note }) => {
		if (noteForm(scene, note) === 'none') {
			return [];
		}
		const box = boxOfNote(scene, note);
		return [{ x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom }];
	});
	for (const { id, frame } of scene.frames) {
		const tag = layout.frames.get(id);
		if (tag != null) {
			boxes.push({ x: frame.x * zoom + tag.dx, y: frame.y * zoom + tag.dy, width: tag.maxWidth, height: FRAME_TAG_HEIGHT });
		}
	}
	for (const item of scene.placements) {
		const name = layout.names.get(item.id);
		const under = layout.unders.get(item.id);
		if (name != null || under != null) {
			const box = boxOfPlacement(scene, item);
			if (name != null) {
				boxes.push({ x: box.x * zoom + name.dx, y: box.y * zoom + name.dy, width: name.width, height: NAME_LINE * name.lines });
			}
			if (under != null) {
				boxes.push({ x: box.x * zoom, y: box.y * zoom + under.dy, width: Math.max(box.width * zoom, 56), height: UNDER_HEIGHT });
			}
		}
	}
	return boxes;
}

function touches(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * Where text goes on the board at a zoom, so it reads at rest: frame titles first, then part names with the biggest parts
 * first, then what's beneath a part. Nothing covers a part, a name, a title or a note. It works in screen pixels.
 *
 * It doesn't look at connections or marks of checks, only at parts and other text: a name is where it is because of its part,
 * and it doesn't jump or shorten because a wire was drawn nearby or a check appeared. A line passing under it gives it a ground.
 */
export function layoutBoardText(scene: TScene, zoom: number, measure: TMeasure): TBoardText {
	const scaled = (box: TBox): TBox => ({ x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom });
	const parts = scene.placements.map((item) => ({ item, box: scaled(boxOfPlacement(scene, item)) }));
	const partGrid = new BoxGrid();
	for (const { box } of parts) {
		partGrid.add(box);
	}
	const taken = new BoxGrid();
	const marks: { id: string; box: TBox }[] = [];
	for (const { id, note } of scene.notes) {
		const form = noteForm(scene, note);
		if (form === 'mark') {
			marks.push({ id, box: scaled(boxOfNote(scene, note)) });
		} else if (form !== 'none') {
			taken.add(scaled(boxOfNote(scene, note)));
		}
	}
	const frames = placeFrameTags(scene, zoom, measure, partGrid, taken);
	const notesUnderTitles = new Set<string>();
	for (const { id, box } of marks) {
		if (taken.hits(box)) {
			notesUnderTitles.add(id);
		} else {
			taken.add(box);
		}
	}
	const names = placeNames(scene, parts, zoom, measure, taken, partGrid);
	const unders = placeUnders(parts, zoom, measure, names, taken, partGrid);
	markLinesUnder(scene, zoom, names, parts);
	return { notesUnderTitles, names, unders, frames, taken, parts: partGrid };
}

/** The whole board's text, with the size on each connection. `view` is what's near the screen, in millimetres. */
export function layoutBoard(scene: TScene, zoom: number, view: TBox, measure: TMeasure, text: TBoardText = layoutBoardText(scene, zoom, measure)): TBoardLayout {
	return { ...text, sizes: placeSizes(scene, zoom, { x: view.x * zoom, y: view.y * zoom, width: view.width * zoom, height: view.height * zoom }, measure, text) };
}

function placeFrameTags(scene: TScene, zoom: number, measure: TMeasure, partGrid: BoxGrid, taken: BoxGrid): Map<string, TFrameTag> {
	const tags = new Map<string, TFrameTag>();
	for (const { id, frame } of scene.frames) {
		const box = { x: frame.x * zoom, y: frame.y * zoom, width: frame.width * zoom, height: frame.height * zoom };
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
			const cost = (taken.hits(spot) ? 100 : 0) + (partGrid.hits(spot) ? 20 : 0) + extra;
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
		taken.add({ x: box.x + dx, y: box.y + dy, width, height: FRAME_TAG_HEIGHT });
	}
	return tags;
}

/**
 * A name's words when it can't say all of them. What's in brackets goes first. Then, where several names on the board start the
 * same, what they share: `Pex-A 1/2" -> 1/2" NPT Male` beside `Pex-A 1/2" -> 3/4" NPT Female` says `1/2" NPT Male`, as a cut from
 * the end would leave them all saying the same thing.
 */
export function shorterNames(texts: Iterable<string>): Map<string, string> {
	const distinct = [...new Set(texts)];
	const shorter = new Map<string, string>();
	for (const text of distinct) {
		const plain = text.replace(/\s*\([^)]*\)\s*$/, '').trim();
		if (plain.length > 0 && plain !== text) {
			shorter.set(text, plain);
		}
	}
	const families = new Map<string, string[][]>();
	for (const text of distinct) {
		const words = text.split(/\s+/);
		if (words.length > 2) {
			const key = words.slice(0, 2).join(' ');
			families.set(key, [...(families.get(key) ?? []), words]);
		}
	}
	for (const family of families.values()) {
		if (family.length < 2) {
			continue;
		}
		let shared = 2;
		while (family.every((words) => words[shared] != null && words[shared] === (family[0] as string[])[shared])) {
			shared += 1;
		}
		for (const words of family) {
			const rest = words.slice(shared);
			while (rest[0] != null && !/[\p{L}\p{N}]/u.test(rest[0])) {
				rest.shift();
			}
			if (rest.length > 0) {
				shorter.set(words.join(' '), rest.join(' '));
			}
		}
	}
	return shorter;
}

interface TNameOption {
	text: string;
	width: number;
	lines: 1 | 2;
	cost: number;
	isShortened: boolean;
}

function placeNames(scene: TScene, parts: { item: TScenePlacement; box: TBox }[], zoom: number, measure: TMeasure, taken: BoxGrid, partGrid: BoxGrid): Map<string, TPartName> {
	const names = new Map<string, TPartName>();
	const seen = new Map<string, TPoint[]>();
	const shorter = shorterNames(scene.placements.map((item) => item.placement.label ?? item.definition.name));
	const boxes = parts.map((part) => part.box);
	const byArea = [...parts].sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height || (a.item.id < b.item.id ? -1 : 1));
	for (const { item, box } of byArea) {
		const text = item.placement.label ?? item.definition.name;
		const longest = Math.max(box.width, box.height);
		const isSmall = longest < NAME_MIN_PIXELS;
		const isFar = zoom < NAME_ALL_ZOOM;
		if (isFar && isSmall) {
			continue;
		}
		const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		// As on a map, the same name doesn't appear right beside itself
		const repeatPixels = isSmall ? REPEAT_PIXELS : longest < MIDDLING_PIXELS ? MIDDLING_REPEAT_PIXELS : 0;
		if (repeatPixels > 0 && (seen.get(text) ?? []).some((other) => Math.hypot(other.x - center.x, other.y - center.y) < repeatPixels)) {
			continue;
		}
		// A name gets its own part's width and half the gap to its neighbours, so close parts can all be named
		const cap = isFar ? Infinity : box.width + neighbourGap(box, boxes);
		const options = nameOptions(text, shorter.get(text) ?? null, box.width, cap, isFar, measure);
		const below = nameGoesBelowPart(item);
		let best: { option: TNameOption; spot: TBox; cost: number } | null = null;
		for (const option of options) {
			const height = NAME_LINE * option.lines;
			const x = option.width <= box.width ? box.x : box.x + box.width / 2 - option.width / 2;
			const middle = box.y + box.height / 2 - height / 2;
			const above = { x, y: box.y - height - NAME_GAP, width: option.width, height };
			const under = { x, y: box.y + box.height + NAME_GAP, width: option.width, height };
			const spots = [
				below ? under : above,
				below ? above : under,
				{ x: box.x + box.width + NAME_GAP + 2, y: middle, width: option.width, height },
				{ x: box.x - option.width - NAME_GAP - 2, y: middle, width: option.width, height }
			];
			for (const [side, spot] of spots.entries()) {
				const cost = option.cost + side * SIDE_COST;
				if ((best == null || cost < best.cost) && !taken.hits(spot) && !partGrid.hits(spot, box)) {
					best = { option, spot, cost };
				}
			}
		}
		if (best == null) {
			continue;
		}
		const { option, spot } = best;
		names.set(item.id, { id: item.id, dx: spot.x - box.x, dy: spot.y - box.y, width: option.width, lines: option.lines, isTiny: isSmall, isOverLine: false, text: option.text, isShortened: option.isShortened });
		taken.add(spot);
		seen.set(text, [...(seen.get(text) ?? []), center]);
	}
	return names;
}

/** The ways a name can be said here, from all of it on one line to cut off on one line. Each is only offered if it fits as said. */
function nameOptions(text: string, short: string | null, partWidth: number, cap: number, isFar: boolean, measure: TMeasure): TNameOption[] {
	const options: TNameOption[] = [];
	const add = (say: string, base: number, isShortened: boolean): void => {
		// Rounding, so a name that fits doesn't lose its last letter
		const full = Math.ceil(measure(say, 'name')) + 10;
		if (full <= Math.min(Math.max(partWidth, ONE_LINE_PIXELS), cap)) {
			options.push({ text: say, width: full, lines: 1, cost: base, isShortened });
			return;
		}
		if (isFar) {
			return;
		}
		// A long word can't wrap, so two lines are at least as wide as it is
		const longestWord = Math.max(...say.split(/\s+/).map((word) => measure(word, 'name'))) + 10;
		const twoLines = Math.max(Math.min(Math.ceil(full / 2) + 14, Math.max(partWidth, 112), cap), NAME_LEAST_WIDTH, Math.min(longestWord, 96));
		if (full <= twoLines * 1.75) {
			options.push({ text: say, width: twoLines, lines: 2, cost: base + (isShortened ? SHORT_TWO_LINES_COST - SHORT_COST : WHOLE_TWO_LINES_COST), isShortened });
		}
	};
	add(text, 0, false);
	if (short != null) {
		add(short, SHORT_COST, true);
	}
	// Last of all it's cut, in the fewest words that fit its part
	const say = short ?? text;
	const wide = Math.max(Math.min(Math.max(partWidth, CUT_PIXELS), cap), NAME_LEAST_WIDTH);
	if (Math.ceil(measure(say, 'name')) + 10 > wide) {
		options.push({ text: say, width: wide, lines: 1, cost: CUT_COST, isShortened: true });
	}
	return options;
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

/** A price is a nicety at a working zoom, so it says itself where there's room and gives way to any name or part */
function placeUnders(parts: { item: TScenePlacement; box: TBox }[], zoom: number, measure: TMeasure, names: Map<string, TPartName>, taken: BoxGrid, partGrid: BoxGrid): Map<string, TPartUnder> {
	const unders = new Map<string, TPartUnder>();
	if (zoom < PRICE_ZOOM) {
		return unders;
	}
	for (const { item, box } of parts) {
		const { price } = item.definition;
		const isSizeUnknown = !item.shape.isTrueScale && zoom >= SIZE_UNKNOWN_ZOOM;
		if (price == null && !isSizeUnknown) {
			continue;
		}
		const money = price != null ? formatMoney(price.amount, price.currency) : null;
		const name = names.get(item.id);
		const nameIsBeneath = name != null && name.dy > 0 && name.dx < box.width;
		const dy = box.height + UNDER_GAP + (nameIsBeneath ? name.lines * NAME_LINE + 2 : 0);
		const width = Math.ceil(measure([money, isSizeUnknown ? 'size unknown' : null].filter((one) => one != null).join('  '), 'size')) + 2;
		const spot = { x: box.x, y: box.y + dy, width, height: UNDER_HEIGHT };
		if (!taken.hits(spot) && !partGrid.hits(spot, box)) {
			unders.set(item.id, { id: item.id, dy, price: money, isSizeUnknown });
			taken.add(spot);
		}
	}
	return unders;
}

/** Which names lie over a line, so they get a ground */
function markLinesUnder(scene: TScene, zoom: number, names: Map<string, TPartName>, parts: { item: TScenePlacement; box: TBox }[]): void {
	if (names.size === 0) {
		return;
	}
	const lines = new BoxGrid();
	const addLine = (a: TPoint, b: TPoint): void => {
		lines.add({ x: Math.min(a.x, b.x) * zoom, y: Math.min(a.y, b.y) * zoom, width: Math.abs(a.x - b.x) * zoom, height: Math.abs(a.y - b.y) * zoom });
	};
	for (const run of scene.runs) {
		for (let index = 0; index < run.drawn.length - 1; index++) {
			addLine(run.drawn[index] as TPoint, run.drawn[index + 1] as TPoint);
		}
	}
	for (const { joint } of scene.joints) {
		const a = anchorOf(scene, joint.a);
		const b = anchorOf(scene, joint.b);
		if (a != null && b != null) {
			addLine(a, { x: b.x, y: a.y });
			addLine({ x: b.x, y: a.y }, b);
		}
	}
	for (const { item, box } of parts) {
		const name = names.get(item.id);
		if (name != null) {
			name.isOverLine = lines.hits({ x: box.x + name.dx, y: box.y + name.dy, width: name.width, height: NAME_LINE * name.lines });
		}
	}
}

function placeSizes(scene: TScene, zoom: number, near: TBox, measure: TMeasure, text: TBoardText): TRunSize[] {
	if (zoom < SIZE_MIN_ZOOM) {
		return [];
	}
	const isSparse = zoom < SIZE_SPARSE_ZOOM;
	const sizes: TRunSize[] = [];
	const placed = new BoxGrid();
	const seen = new Map<string, TPoint[]>();
	const longestFirst = scene.runs.filter((run) => run.run.materialId != null).map((run) => ({ run, stretches: stretchesOf(run, zoom) })).sort((a, b) => (b.stretches[0]?.length ?? 0) - (a.stretches[0]?.length ?? 0));
	for (const { run, stretches } of longestFirst) {
		const material = run.run.materialId != null ? scene.project.parts[run.run.materialId]?.definition : null;
		if (material == null) {
			continue;
		}
		const short = shortMaterialName(material.name);
		const say = zoom >= SIZE_LENGTH_ZOOM ? `${short}  ${runLengthText(run)}` : short;
		const width = measure(say, 'size') + 8;
		let isPlaced = false;
		for (const stretch of stretches) {
			if (isPlaced || stretch.length < width + 16 || (isSparse && stretch.length < 90)) {
				break;
			}
			for (const along of [0.3, 0.7, 0.5, 0.15, 0.85]) {
				const x = stretch.a.x + (stretch.b.x - stretch.a.x) * along;
				const y = stretch.a.y + (stretch.b.y - stretch.a.y) * along;
				const spot = { x: x - width / 2, y: y - SIZE_HEIGHT / 2, width, height: SIZE_HEIGHT };
				const isRepeat = (seen.get(say) ?? []).some((other) => Math.hypot(other.x - x, other.y - y) < SIZE_REPEAT_PIXELS * (isSparse ? 3 : 1));
				if (!touches(spot, near) || isRepeat || text.taken.hits(spot) || placed.hits(spot) || text.parts.hits(spot)) {
					continue;
				}
				sizes.push({ id: run.id, text: say, x, y });
				placed.add(spot);
				seen.set(say, [...(seen.get(say) ?? []), { x, y }]);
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
