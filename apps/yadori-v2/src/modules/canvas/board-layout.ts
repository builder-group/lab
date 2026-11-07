import type { TCore } from '@/environment/core';
import { formatMoney } from '@/modules/inspector/format';
import type { TBox, TPoint } from './camera';
import { shortMaterialName } from './looks';
import { portLayout } from './ports';
import { formatMetres } from './rolls';
import { autoRoute, nearestOnRoute, routeLength } from './routes';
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
const ONE_LINE_PIXELS = 180;
/** And cut off, this much */
const CUT_PIXELS = 96;
/** And on two lines, this much */
const TWO_LINES_PIXELS = 132;
/** A small part's name doesn't repeat this close on screen */
const REPEAT_PIXELS = 260;
/** A middling part's name doesn't repeat right beside itself either, where a row of the same thing would only say it again */
const MIDDLING_PIXELS = 120;
const MIDDLING_REPEAT_PIXELS = 120;
/** What each next side costs, away from the one a name prefers, and each step along a side */
const SIDE_COST = 5;
const SLIDE_COST = 1;
/** A name a little further out, clear of a line that runs close along its part */
const OUT_PIXELS = 14;
const OUT_COST = 2;
/** How far a name stands past the middle of its part when it keeps to one side of it */
const PAST_MIDDLE = 4;
/** A line through a name costs more than cutting the name, as a name that's crossed can't be read at all */
const LINE_COST = 18;
const MOST_LINES_UNDER_NAME = 2;
/** Standing outside the frame its part is in reads as belonging to something else */
const OUT_OF_FRAME_COST = 24;
/** Past the edge of all the frames, where a view that frames the board would cut it off */
const OUT_OF_BOARD_COST = 40;
/** What it costs a label to leave where it was */
const LEAVING_COST = 6;
/** Words keep this far from other words, so two names don't read as one */
const TEXT_PAD = 3;
const LINE_PAD = 2;
/** How far a ring on a part's edge stands out of it */
const RING_PIXELS = 5;
/** What each shorter way of saying a name costs. A name says all of itself on the far side of a part before it's cut. */
const WHOLE_TWO_LINES_COST = 2;
const SHORT_COST = 6;
const SHORT_TWO_LINES_COST = 7;
const CUT_COST = 16;

export const FRAME_TAG_HEIGHT = 20;
const FRAME_TAG_INSET = 5;
/** A line under a frame's title costs less than a part under it, and a word under it isn't an option */
const FRAME_LINE_COST = 10;
const FRAME_PART_COST = 40;
const FRAME_LARGE_ZOOM = 0.35;
const FRAME_LARGE_TEXT = 16 / 12;
const FRAME_TAG_LARGE_HEIGHT = 24;
const FRAME_TEXT_COST = 200;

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

/** Which side of its part a name stands on, how far along that side, and how far out */
export interface TNamePlace {
	side: 'top' | 'bottom' | 'right' | 'left';
	slide: 0 | 1 | 2 | 3 | 4;
	out: 0 | 1;
}

export interface TPartName {
	id: string;
	/** From the part's top-left, in pixels */
	dx: number;
	dy: number;
	width: number;
	lines: 1 | 2;
	isTiny: boolean;
	/** A connection passes under it because there was nowhere better, so it needs a ground to read on */
	isOverLine: boolean;
	/** How many frames it stands in, for that ground to match what's around it */
	frames: number;
	text: string;
	/** Says less than the part's whole name, so a hover says the rest */
	isShortened: boolean;
	place: TNamePlace;
}

/** What's beneath a part: its price, and that its size isn't known */
export interface TPartUnder {
	id: string;
	dx: number;
	dy: number;
	price: string | null;
	isSizeUnknown: boolean;
}

export interface TFrameTag {
	id: string;
	dx: number;
	dy: number;
	maxWidth: number;
	/** Across a whole board, the outermost frames are read first, like a map's regions */
	isLarge: boolean;
}

export interface TRunSize {
	id: string;
	text: string;
	/** Its middle, in pixels */
	x: number;
	y: number;
	width: number;
	/** How many frames it stands in, for its ground to match what's around it */
	frames: number;
}

export interface TBoardLayout {
	/** Notes showing as a mark or a few words that a frame's title covers. A title says more, and they show closer in. */
	notesUnderTitles: Set<string>;
	names: Map<string, TPartName>;
	unders: Map<string, TPartUnder>;
	frames: Map<string, TFrameTag>;
	sizes: TRunSize[];
	taken: BoxGrid;
	parts: BoxGrid;
}

/**
 * Where each label stood after the last pass. A label takes its spot back before anything new is placed, so a change somewhere
 * else can't send it elsewhere, and it only moves when its own part or line has, or when something really lies there now.
 */
export class LayoutMemory {
	zoom: number | null = null;
	/** The version of the project it read. Only an edit can send a label looking for a new place. */
	project: TCore.Project | null = null;
	/** With how many lines it had to lie on, as one more is what sends it looking again */
	names = new Map<string, { place: TNamePlace; option: TNameOption; through: number }>();
	/** The one place each name has on its part, kept while it doesn't show. Another zoom can hide a name there, and not send it elsewhere. */
	homes = new Map<string, { place: TNamePlace; zoom: number; through: number }>();
	/** Where a size stands on its line, in millimetres, and how far off the line in pixels */
	sizes = new Map<string, { x: number; y: number; dx: number; dy: number }>();

	/** What it holds now, to come back to */
	copy(): LayoutMemory {
		const copy = new LayoutMemory();
		copy.zoom = this.zoom;
		copy.project = this.project;
		copy.names = this.names;
		copy.homes = new Map(this.homes);
		copy.sizes = this.sizes;
		return copy;
	}
}

/** The one layout of a board at a time, whoever asks, kept with its memory */
export class BoardLayouts {
	private memory = new LayoutMemory();
	private last: { scene: TScene; zoom: number; lanes: number; layout: TBoardLayout } | null = null;
	/** What each version of the project read, so undoing to one brings back what was there and not a new arrangement */
	private byVersion = new WeakMap<TCore.Project, LayoutMemory>();

	at(scene: TScene, zoom: number, measure: TMeasure): TBoardLayout {
		const { last } = this;
		if (last?.scene === scene && last.zoom === zoom && last.lanes === scene.lanesZoom) {
			return last.layout;
		}
		const remembered = last?.scene.project !== scene.project ? this.byVersion.get(scene.project) : undefined;
		if (remembered != null) {
			this.memory = remembered.copy();
		}
		const layout = layoutBoard(scene, zoom, measure, this.memory);
		this.byVersion.set(scene.project, this.memory.copy());
		this.last = { scene, zoom, lanes: scene.lanesZoom, layout };
		return layout;
	}

	/** A project just opened is read afresh, so opening it twice reads the same */
	forget(): void {
		this.memory = new LayoutMemory();
		this.last = null;
		this.byVersion = new WeakMap();
	}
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
export function textBoxesOf(scene: TScene, zoom: number, layout: TBoardLayout): TBox[] {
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
			boxes.push({ x: frame.x * zoom + tag.dx, y: frame.y * zoom + tag.dy, width: tag.maxWidth, height: tag.isLarge ? FRAME_TAG_LARGE_HEIGHT : FRAME_TAG_HEIGHT });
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
				boxes.push({ x: box.x * zoom + under.dx, y: box.y * zoom + under.dy, width: Math.max(box.width * zoom, 56), height: UNDER_HEIGHT });
			}
		}
	}
	return boxes;
}

function touches(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function padded(box: TBox, by: number): TBox {
	return { x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 };
}

interface TBoardPart {
	item: TScenePlacement;
	/** Its body, in pixels */
	box: TBox;
	/** What it takes on screen at rest, its rings included */
	footprint: TBox;
}

interface TLine {
	a: TPoint;
	b: TPoint;
	owner: string;
}

/** Whether a line passes through a box, also when it isn't square */
function lineInBox(line: TLine, box: TBox): boolean {
	let from = 0;
	let to = 1;
	const dx = line.b.x - line.a.x;
	const dy = line.b.y - line.a.y;
	const edges: [number, number][] = [
		[-dx, line.a.x - box.x],
		[dx, box.x + box.width - line.a.x],
		[-dy, line.a.y - box.y],
		[dy, box.y + box.height - line.a.y]
	];
	for (const [p, q] of edges) {
		if (p === 0) {
			if (q <= 0) {
				return false;
			}
		} else if (p < 0) {
			from = Math.max(from, q / p);
		} else {
			to = Math.min(to, q / p);
		}
	}
	return from < to || (dx === 0 && dy === 0);
}

/** The lines on the board on screen, found by where they are */
export class LineGrid {
	private readonly cells = new Map<number, TLine[]>();

	add(a: TPoint, b: TPoint, owner: string): void {
		const line = { a, b, owner };
		for (let column = Math.floor(Math.min(a.x, b.x) / GRID_CELL); column <= Math.floor(Math.max(a.x, b.x) / GRID_CELL); column++) {
			for (let row = Math.floor(Math.min(a.y, b.y) / GRID_CELL); row <= Math.floor(Math.max(a.y, b.y) / GRID_CELL); row++) {
				const key = column * 65536 + row;
				const cell = this.cells.get(key);
				if (cell != null) {
					cell.push(line);
				} else {
					this.cells.set(key, [line]);
				}
			}
		}
	}

	/** How many connections pass through a box, leaving one out */
	through(box: TBox, except?: string): number {
		const owners: string[] = [];
		for (let column = Math.floor(box.x / GRID_CELL); column <= Math.floor((box.x + box.width) / GRID_CELL); column++) {
			for (let row = Math.floor(box.y / GRID_CELL); row <= Math.floor((box.y + box.height) / GRID_CELL); row++) {
				for (const line of this.cells.get(column * 65536 + row) ?? []) {
					if (line.owner !== except && !owners.includes(line.owner) && lineInBox(line, box)) {
						owners.push(line.owner);
					}
				}
			}
		}
		return owners.length;
	}
}

/** How many frames a point on screen stands in, as each one tints what's under it a little more */
function framesAt(scene: TScene, zoom: number, x: number, y: number): number {
	let count = 0;
	for (const { frame } of scene.frames) {
		if (x >= frame.x * zoom && x <= (frame.x + frame.width) * zoom && y >= frame.y * zoom && y <= (frame.y + frame.height) * zoom) {
			count += 1;
		}
	}
	return count;
}

function linesOfBoard(scene: TScene, zoom: number): LineGrid {
	const lines = new LineGrid();
	const onScreen = (point: TPoint): TPoint => ({ x: point.x * zoom, y: point.y * zoom });
	for (const run of scene.runs) {
		for (let index = 0; index < run.drawn.length - 1; index++) {
			lines.add(onScreen(run.drawn[index] as TPoint), onScreen(run.drawn[index + 1] as TPoint), run.id);
		}
	}
	for (const { id, joint } of scene.joints) {
		const a = anchorOf(scene, joint.a);
		const b = anchorOf(scene, joint.b);
		if (a != null && b != null) {
			const route = autoRoute(a, b);
			for (let index = 0; index < route.length - 1; index++) {
				lines.add(onScreen(route[index] as TPoint), onScreen(route[index + 1] as TPoint), id);
			}
		}
	}
	return lines;
}

/**
 * Everything the board says, placed in one pass in screen pixels: frame titles, then part names with the biggest parts first, then
 * what's beneath a part, then sizes on connections. Nothing covers a part, a name, a title or a note, and words keep off lines that
 * aren't their own. A check's mark comes last and keeps off all of this, so a check appearing moves nothing.
 *
 * With a memory, labels that can stand where they stood take their spots first, so what's elsewhere stays where it is, and a pass
 * after an edit only has to look for spots for the few that can't. Connections drawn after a name was placed count: a line through
 * it is the one thing that sends it to the next clear spot. With nowhere clear it stays and gets a ground.
 */
export function layoutBoard(scene: TScene, zoom: number, measure: TMeasure, memory: LayoutMemory = new LayoutMemory()): TBoardLayout {
	const scaled = (box: TBox): TBox => ({ x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom });
	const parts = scene.placements.map((item) => {
		const box = scaled(boxOfPlacement(scene, item));
		// A part waiting to be wired has its rings out at rest, so what it takes on screen is more than its body
		const room = isWaitingToBeWired(scene, item) ? ringRoom(scene, item, box, zoom) : null;
		const footprint = room != null ? { x: box.x - room.left, y: box.y - room.top, width: box.width + room.left + room.right, height: box.height + room.top + room.bottom } : box;
		return { item, box, footprint };
	});
	const partGrid = new BoxGrid();
	for (const { footprint } of parts) {
		partGrid.add(footprint);
	}
	const lines = linesOfBoard(scene, zoom);
	const taken = new BoxGrid();
	const marks: { id: string; box: TBox }[] = [];
	for (const { id, note } of scene.notes) {
		const form = noteForm(scene, note);
		if (form === 'mark' || form === 'excerpt') {
			marks.push({ id, box: scaled(boxOfNote(scene, note)) });
		} else if (form !== 'none') {
			taken.add(scaled(boxOfNote(scene, note)));
		}
	}
	const frames = placeFrameTags(scene, zoom, measure, partGrid, taken, lines);
	const notesUnderTitles = new Set<string>();
	for (const { id, box } of marks) {
		if (taken.hits(box)) {
			notesUnderTitles.add(id);
		} else {
			taken.add(box);
		}
	}
	const isSameZoom = memory.zoom === zoom;
	const names = placeNames(scene, parts, zoom, measure, taken, partGrid, lines, memory, isSameZoom);
	const unders = placeUnders(parts, zoom, measure, names, taken, partGrid, lines);
	const sizes = placeSizes(scene, zoom, measure, taken, partGrid, lines, memory, isSameZoom);
	memory.zoom = zoom;
	memory.project = scene.project;
	return { notesUnderTitles, names, unders, frames, sizes, taken, parts: partGrid };
}

/** What's near the screen of a board's sizes. `view` is in millimetres. */
export function sizesInView(layout: TBoardLayout, zoom: number, view: TBox): TRunSize[] {
	const near = { x: view.x * zoom, y: view.y * zoom, width: view.width * zoom, height: view.height * zoom };
	return layout.sizes.filter((size) => touches({ x: size.x - size.width / 2, y: size.y - SIZE_HEIGHT / 2, width: size.width, height: SIZE_HEIGHT }, near));
}

/** A frame's title always stands at its top-left corner: inside it, or just above the frame when something's already there */
function placeFrameTags(scene: TScene, zoom: number, measure: TMeasure, partGrid: BoxGrid, taken: BoxGrid, lines: LineGrid): Map<string, TFrameTag> {
	const tags = new Map<string, TFrameTag>();
	for (const { id, frame, depth } of scene.frames) {
		const box = { x: frame.x * zoom, y: frame.y * zoom, width: frame.width * zoom, height: frame.height * zoom };
		const isLarge = depth === 0 && zoom < FRAME_LARGE_ZOOM;
		const height = isLarge ? FRAME_TAG_LARGE_HEIGHT : FRAME_TAG_HEIGHT;
		// A title may run a little past a small frame, rather than losing its last letters
		const full = measure(frame.name, 'frame') * (isLarge ? FRAME_LARGE_TEXT : 1) + 12;
		const maxWidth = Math.max(box.width - FRAME_TAG_INSET * 2, Math.min(full, box.width * 1.4), 24);
		const width = Math.min(full, maxWidth);
		const tries = [
			{ dx: FRAME_TAG_INSET, dy: FRAME_TAG_INSET, extra: 0 },
			{ dx: 0, dy: -height - 3, extra: 4 },
			{ dx: FRAME_TAG_INSET, dy: FRAME_TAG_INSET + height + 3, extra: 30 },
			{ dx: FRAME_TAG_INSET + width + 8, dy: FRAME_TAG_INSET, extra: 34 }
		];
		let best: { dx: number; dy: number; cost: number } | null = null;
		for (const { dx, dy, extra } of tries) {
			const spot = { x: box.x + dx, y: box.y + dy, width, height };
			const cost = (taken.hits(spot) ? FRAME_TEXT_COST : 0) + (partGrid.hits(spot) ? FRAME_PART_COST : 0) + lines.through(spot) * FRAME_LINE_COST + extra;
			if (best == null || cost < best.cost) {
				best = { dx, dy, cost };
			}
			if (cost === 0) {
				break;
			}
		}
		const dx = best?.dx ?? FRAME_TAG_INSET;
		const dy = best?.dy ?? FRAME_TAG_INSET;
		tags.set(id, { id, dx, dy, maxWidth, isLarge });
		taken.add({ x: box.x + dx, y: box.y + dy, width, height });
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

export interface TNameOption {
	text: string;
	width: number;
	lines: 1 | 2;
	cost: number;
	isShortened: boolean;
}

/** How far rings stand out of each side of a part, in pixels: those on its edge always, and those stepped out while it waits to be wired */
function ringRoom(scene: TScene, item: TScenePlacement, box: TBox, zoom: number): Record<TNamePlace['side'], number> {
	const room = { top: 0, bottom: 0, left: 0, right: 0 };
	if (item.shape.ports.length === 0) {
		return room;
	}
	const layout = portLayout(item.shape, item.placement.rotation, zoom);
	if (layout.isStepped && !isWaitingToBeWired(scene, item)) {
		return room;
	}
	for (const spot of layout.spots) {
		room.top = Math.max(room.top, Math.min(RING_PIXELS - spot.y, 44));
		room.bottom = Math.max(room.bottom, Math.min(spot.y + RING_PIXELS - box.height, 44));
		room.left = Math.max(room.left, Math.min(RING_PIXELS - spot.x, 44));
		room.right = Math.max(room.right, Math.min(spot.x + RING_PIXELS - box.width, 44));
	}
	return room;
}

function isWaitingToBeWired(scene: TScene, item: TScenePlacement): boolean {
	return item.shape.ports.length > 0 && !item.shape.ports.some((port) => scene.connectedPorts.has(`${item.id}:${port.port.id}`));
}

function nameSpot(place: TNamePlace, option: TNameOption, box: TBox, room: Record<TNamePlace['side'], number>): TBox {
	const height = NAME_LINE * option.lines;
	const { width } = option;
	const gap = NAME_GAP + room[place.side] + place.out * OUT_PIXELS;
	if (place.side === 'top' || place.side === 'bottom') {
		// Centred first at every zoom, as what's kept relative to a part has to mean the same when it's larger on screen
		const middle = box.x + box.width / 2 - width / 2;
		// The last two stand wholly to one side of the part's middle, where a line leaving its port goes
		const x = place.slide === 0 ? middle : place.slide === 1 ? box.x : place.slide === 2 ? box.x + box.width - width : place.slide === 3 ? box.x + box.width / 2 + PAST_MIDDLE : box.x + box.width / 2 - width - PAST_MIDDLE;
		return { x, y: place.side === 'top' ? box.y - height - gap : box.y + box.height + gap, width, height };
	}
	const y = place.slide === 0 ? box.y + box.height / 2 - height / 2 : place.slide === 1 ? box.y : place.slide === 2 ? box.y + box.height - height : place.slide === 3 ? box.y + box.height / 2 + PAST_MIDDLE : box.y + box.height / 2 - height - PAST_MIDDLE;
	return { x: place.side === 'right' ? box.x + box.width + gap + 2 : box.x - width - gap - 2, y, width, height };
}

function isWithin(inner: TBox, outer: TBox): boolean {
	return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

function unionOfBoxes(boxes: TBox[]): TBox {
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	return { x: left, y: top, width: Math.max(...boxes.map((box) => box.x + box.width)) - left, height: Math.max(...boxes.map((box) => box.y + box.height)) - top };
}

function samePlace(a: TNamePlace | undefined, b: TNamePlace): boolean {
	return a != null && a.side === b.side && a.slide === b.slide && a.out === b.out;
}

function placeNames(scene: TScene, parts: TBoardPart[], zoom: number, measure: TMeasure, taken: BoxGrid, partGrid: BoxGrid, lines: LineGrid, memory: LayoutMemory, isSameZoom: boolean): Map<string, TPartName> {
	const names = new Map<string, TPartName>();
	const seen = new Map<string, TPoint[]>();
	const seats = new Map<string, { place: TNamePlace; option: TNameOption; through: number }>();
	const shorter = shorterNames(scene.placements.map((item) => item.placement.label ?? item.definition.name));
	const boxes = parts.map((part) => part.box);
	const byArea = [...parts].sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height || (a.item.id < b.item.id ? -1 : 1));
	const isFar = zoom < NAME_ALL_ZOOM;
	const board = unionOfBoxes(scene.frames.map(({ frame }) => ({ x: frame.x * zoom, y: frame.y * zoom, width: frame.width * zoom, height: frame.height * zoom })));
	const isFree = (spot: TBox, own: TBoardPart): boolean => !taken.hits(padded(spot, TEXT_PAD)) && !partGrid.hits(spot, own.footprint);
	const seat = (item: TScenePlacement, box: TBox, spot: TBox, place: TNamePlace, option: TNameOption, text: string): void => {
		const isSmall = Math.max(box.width, box.height) < NAME_MIN_PIXELS;
		const through = lines.through(padded(spot, LINE_PAD));
		names.set(item.id, { id: item.id, dx: spot.x - box.x, dy: spot.y - box.y, width: option.width, lines: option.lines, isTiny: isSmall, isOverLine: through > 0, frames: framesAt(scene, zoom, spot.x, spot.y), text: option.text, isShortened: option.isShortened, place });
		taken.add(spot);
		seats.set(item.id, { place, option, through });
		const home = memory.homes.get(item.id);
		if (home == null || !samePlace(home.place, place)) {
			memory.homes.set(item.id, { place, zoom, through });
		}
		seen.set(text, [...(seen.get(text) ?? []), { x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
	};

	const isThinnedOut = ({ box }: TBoardPart, text: string): boolean => {
		const longest = Math.max(box.width, box.height);
		const isSmall = longest < NAME_MIN_PIXELS;
		if (isFar && isSmall) {
			return true;
		}
		const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		// As on a map, the same name doesn't appear right beside itself
		const repeatPixels = isSmall ? REPEAT_PIXELS : longest < MIDDLING_PIXELS ? MIDDLING_REPEAT_PIXELS : 0;
		return repeatPixels > 0 && (seen.get(text) ?? []).some((other) => Math.hypot(other.x - center.x, other.y - center.y) < repeatPixels);
	};
	// A name gets its own part's width and half the gap to its neighbours, so close parts can all be named
	const optionsFor = ({ box }: TBoardPart, text: string): TNameOption[] => nameOptions(text, shorter.get(text) ?? null, box.width, isFar ? Infinity : box.width + neighbourGap(box, boxes), isFar, measure);

	// What can stand where it stood goes first, so nothing placed below can take its spot
	const left: TBoardPart[] = [];
	for (const part of byArea) {
		const { item, box } = part;
		const remembered = isSameZoom ? memory.names.get(item.id) : undefined;
		const text = item.placement.label ?? item.definition.name;
		if (remembered != null && (remembered.option.text === text || remembered.option.isShortened)) {
			const spot = nameSpot(remembered.place, remembered.option, box, ringRoom(scene, item, box, zoom));
			if (isFree(spot, part) && lines.through(padded(spot, LINE_PAD)) <= remembered.through) {
				seat(item, box, spot, remembered.place, remembered.option, text);
				continue;
			}
			if (memory.project !== scene.project) {
				left.push(part);
				continue;
			}
		}
		const home = memory.homes.get(item.id);
		if (home == null) {
			left.push(part);
			continue;
		}
		// It has one place on its part. What doesn't fit there at this zoom says less or fades, and doesn't travel.
		if (!isThinnedOut(part, text)) {
			const room = ringRoom(scene, item, box, zoom);
			for (const option of optionsFor(part, text)) {
				const spot = nameSpot(home.place, option, box, room);
				// Only where it had no better choice does it lie on a line. At another zoom that's a reason to fade.
				if (isFree(spot, part) && lines.through(padded(spot, LINE_PAD)) <= (Math.abs(home.zoom / zoom - 1) < 0.02 ? home.through : 0)) {
					seat(item, box, spot, home.place, option, text);
					break;
				}
			}
		}
	}

	for (const part of left) {
		const { item, box } = part;
		const text = item.placement.label ?? item.definition.name;
		if (isThinnedOut(part, text)) {
			continue;
		}
		const options = optionsFor(part, text);
		const first = nameGoesBelowPart(item) ? 'bottom' : 'top';
		const sides = [first, first === 'top' ? 'bottom' : 'top', 'right', 'left'] as TNamePlace['side'][];
		const room = ringRoom(scene, item, box, zoom);
		const remembered = memory.homes.get(item.id)?.place;
		const frame = item.placement.frameId != null ? scene.project.frames[item.placement.frameId] : null;
		const home = frame != null ? { x: frame.x * zoom, y: frame.y * zoom, width: frame.width * zoom, height: frame.height * zoom } : null;
		const isInBoard = isWithin(box, board);
		let best: { option: TNameOption; spot: TBox; place: TNamePlace; cost: number } | null = null;
		for (const option of options) {
			if (best != null && best.cost + LEAVING_COST <= option.cost) {
				break;
			}
			for (const [sideRank, side] of sides.entries()) {
				for (const slide of [0, 1, 2, 3, 4] as const) {
					for (const out of isFar ? ([0] as const) : ([0, 1] as const)) {
						const place = { side, slide, out };
						const spot = nameSpot(place, option, box, room);
						if (isFree(spot, part)) {
							const through = lines.through(padded(spot, LINE_PAD));
							const isAtHome = home == null || isWithin(spot, home);
							const cost = option.cost + sideRank * SIDE_COST + slide * SLIDE_COST + out * OUT_COST + through * LINE_COST + (isAtHome ? 0 : OUT_OF_FRAME_COST) + (isInBoard && !isWithin(spot, board) ? OUT_OF_BOARD_COST : 0) - (samePlace(remembered, place) ? LEAVING_COST : 0);
							if (best == null || cost < best.cost) {
								best = { option, spot, place, cost };
							}
						}
					}
				}
			}
		}
		// Under more lines than that it would hide them and still not read, so it stays out, and a hover says it
		if (best != null && lines.through(padded(best.spot, LINE_PAD)) <= MOST_LINES_UNDER_NAME) {
			seat(item, box, best.spot, best.place, best.option, text);
		}
	}
	memory.names = seats;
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
		// Only if the words really fall into two lines at that width, so nothing's lost to a third
		const twoLines = Math.max(narrowestTwoLines(say, measure) + 10, NAME_LEAST_WIDTH);
		if (twoLines <= Math.min(Math.max(partWidth, TWO_LINES_PIXELS), cap) && twoLines < full) {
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

/** How wide words have to stand to fall into two lines at their best break. Infinity for one word, which can't break. */
function narrowestTwoLines(text: string, measure: TMeasure): number {
	const words = text.split(/\s+/);
	let narrowest = Infinity;
	for (let index = 1; index < words.length; index++) {
		narrowest = Math.min(narrowest, Math.max(measure(words.slice(0, index).join(' '), 'name'), measure(words.slice(index).join(' '), 'name')));
	}
	return Math.ceil(narrowest);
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

/** A price is a nicety at a working zoom, so it says itself where there's room and gives way to any name, part or line */
function placeUnders(parts: TBoardPart[], zoom: number, measure: TMeasure, names: Map<string, TPartName>, taken: BoxGrid, partGrid: BoxGrid, lines: LineGrid): Map<string, TPartUnder> {
	const unders = new Map<string, TPartUnder>();
	if (zoom < PRICE_ZOOM) {
		return unders;
	}
	for (const { item, box, footprint } of parts) {
		const { price } = item.definition;
		const isSizeUnknown = !item.shape.isTrueScale && zoom >= SIZE_UNKNOWN_ZOOM;
		if (price == null && !isSizeUnknown) {
			continue;
		}
		const money = price != null ? formatMoney(price.amount, price.currency) : null;
		const name = names.get(item.id);
		const nameIsBeneath = name != null && name.dy > 0 && name.dx < box.width;
		const dy = box.height + UNDER_GAP + (nameIsBeneath ? name.lines * NAME_LINE + 2 + name.dy - box.height - NAME_GAP : 0);
		const width = Math.ceil(measure([money, isSizeUnknown ? 'size unknown' : null].filter((one) => one != null).join('  '), 'size')) + 2;
		for (const dx of [0, box.width - width]) {
			const spot = { x: box.x + dx, y: box.y + dy, width, height: UNDER_HEIGHT };
			if (!taken.hits(padded(spot, 1)) && !partGrid.hits(spot, footprint) && lines.through(spot) === 0) {
				unders.set(item.id, { id: item.id, dx, dy, price: money, isSizeUnknown });
				taken.add(spot);
				break;
			}
		}
	}
	return unders;
}

function placeSizes(scene: TScene, zoom: number, measure: TMeasure, taken: BoxGrid, partGrid: BoxGrid, lines: LineGrid, memory: LayoutMemory, isSameZoom: boolean): TRunSize[] {
	if (zoom < SIZE_MIN_ZOOM) {
		return [];
	}
	const isSparse = zoom < SIZE_SPARSE_ZOOM;
	const sizes: TRunSize[] = [];
	const seats = new Map<string, { x: number; y: number; dx: number; dy: number }>();
	const seen = new Map<string, TPoint[]>();
	const longestFirst = scene.runs
		.filter((run) => run.run.materialId != null)
		.map((run) => ({ run, stretches: stretchesOf(run, zoom) }))
		.sort((a, b) => (b.stretches[0]?.length ?? 0) - (a.stretches[0]?.length ?? 0) || (a.run.id < b.run.id ? -1 : 1));
	const sayOf = (run: TSceneRun): string | null => {
		const material = run.run.materialId != null ? scene.project.parts[run.run.materialId]?.definition : null;
		if (material == null) {
			return null;
		}
		const short = shortMaterialName(material.name);
		return zoom >= SIZE_LENGTH_ZOOM ? `${short}  ${runLengthText(run)}` : short;
	};
	const boxAt = (x: number, y: number, width: number): TBox => ({ x: x - width / 2, y: y - SIZE_HEIGHT / 2, width, height: SIZE_HEIGHT });
	const isClear = (run: TSceneRun, spot: TBox): boolean => !taken.hits(padded(spot, 1)) && !partGrid.hits(spot) && lines.through(padded(spot, 1), run.id) === 0;
	const seat = (run: TSceneRun, say: string, width: number, x: number, y: number, dx: number, dy: number): void => {
		sizes.push({ id: run.id, text: say, x: x + dx, y: y + dy, width, frames: framesAt(scene, zoom, x + dx, y + dy) });
		taken.add(boxAt(x + dx, y + dy, width));
		seats.set(run.id, { x: x / zoom, y: y / zoom, dx, dy });
		seen.set(say, [...(seen.get(say) ?? []), { x, y }]);
	};

	// A size takes back its spot on its line first, or the nearest point to it if its line has moved
	const left: typeof longestFirst = [];
	for (const entry of longestFirst) {
		const { run } = entry;
		const remembered = memory.sizes.get(run.id);
		const say = sayOf(run);
		if (say == null) {
			continue;
		}
		const nearest = remembered != null ? nearestOnRoute(run.drawn, remembered) : null;
		if (remembered != null && nearest != null) {
			const width = measure(say, 'size') + 8;
			const x = nearest.point.x * zoom;
			const y = nearest.point.y * zoom;
			const stretch = entry.stretches.find((one) => Math.hypot(one.a.x - x, one.a.y - y) + Math.hypot(one.b.x - x, one.b.y - y) <= one.length + 0.5);
			const isHeld = stretch != null && stretch.length >= (Math.abs(stretch.a.y - stretch.b.y) < 1 ? width + 4 : SIZE_HEIGHT + 4);
			const isThinnedOut = !isSameZoom && ((isSparse && (stretch?.length ?? 0) < 90) || (seen.get(say) ?? []).some((other) => Math.hypot(other.x - x, other.y - y) < SIZE_REPEAT_PIXELS * (isSparse ? 3 : 1)));
			if (isHeld && !isThinnedOut && isClear(run, boxAt(x + remembered.dx, y + remembered.dy, width))) {
				seat(run, say, width, x, y, remembered.dx, remembered.dy);
				continue;
			}
			// Another zoom can hide it there, and doesn't send it elsewhere on its line
			if (!isSameZoom) {
				seats.set(run.id, remembered);
				continue;
			}
		}
		left.push(entry);
	}

	for (const { run, stretches } of left) {
		const say = sayOf(run);
		if (say == null) {
			continue;
		}
		const width = measure(say, 'size') + 8;
		const spotFor = (): void => {
			// On its own line first, then beside it, where others run along with it
			for (const isBeside of [false, true]) {
				for (const stretch of stretches) {
					const isAcross = Math.abs(stretch.a.y - stretch.b.y) < 1;
					if (stretch.length < (isAcross ? width + 16 : SIZE_HEIGHT + 24) || (isSparse && stretch.length < 90)) {
						break;
					}
					for (const along of [0.5, 0.3, 0.7, 0.15, 0.85]) {
						const x = stretch.a.x + (stretch.b.x - stretch.a.x) * along;
						const y = stretch.a.y + (stretch.b.y - stretch.a.y) * along;
						if ((seen.get(say) ?? []).some((other) => Math.hypot(other.x - x, other.y - y) < SIZE_REPEAT_PIXELS * (isSparse ? 3 : 1))) {
							continue;
						}
						const reach = isAcross ? SIZE_HEIGHT / 2 + 2 : width / 2 + 3;
						const offsets = isBeside ? [reach, -reach] : [0];
						for (const offset of offsets) {
							const dx = isAcross ? 0 : offset;
							const dy = isAcross ? offset : 0;
							if (isClear(run, boxAt(x + dx, y + dy, width))) {
								seat(run, say, width, x, y, dx, dy);
								return;
							}
						}
					}
				}
			}
		};
		spotFor();
	}
	memory.sizes = seats;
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
