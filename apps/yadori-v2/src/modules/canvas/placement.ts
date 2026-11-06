import { boxesTouch, type TBox, type TPoint } from './camera';

/** Where a part lies along the way a system runs, as its pack orders them. Only comparable within a pack. */
export interface TFlowPlace {
	pack: string;
	rank: number;
	/** How far along, from 0 to 1 */
	along: number;
}

export interface TPlacedThing {
	box: TBox;
	flow: TFlowPlace | null;
}

export interface TSpotAsk {
	/** The new part's size, in millimetres */
	width: number;
	height: number;
	/** How wide its name stands, centred on it. Past the part's own width that needs room too. */
	nameWidth: number;
	flow: TFlowPlace | null;
	/** What's on the canvas. Nothing here ever moves. */
	parts: TPlacedThing[];
	/** What else keeps it off: a box around each straight stretch of a connection, and around each note */
	lines: TBox[];
	/** What's selected or was placed last, which it goes next to */
	anchor: TPlacedThing | null;
	/** The ways to look for room, most wanted first. Each is what's clear on screen, in millimetres. */
	views: TBox[];
	/** Room kept between things, in millimetres: across, and between rows, where a name stands */
	gapX: number;
	gapY: number;
}

/** Far enough either way to cover any view that's still a working distance */
const REACH_COLUMNS = 8;
const REACH_ROWS = 6;

/** The wrong side of what it goes next to is only for when the right side has no room left */
const WRONG_SIDE = 40;
/** On the wrong side of something else in the same row, the connection between them would double back */
const AGAINST_THE_FLOW = 6;

function centreOf(box: TBox): TPoint {
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Which way along the flow it goes from the other: 1 further on, -1 before it, 0 the same, null when they can't be compared */
function flowFrom(own: TFlowPlace | null, other: TFlowPlace | null): -1 | 0 | 1 | null {
	if (own == null || other == null || own.pack !== other.pack) {
		return null;
	}
	return own.rank === other.rank ? 0 : own.rank > other.rank ? 1 : -1;
}

function boxAround(ask: TSpotAsk, centre: TPoint): TBox {
	const width = Math.max(ask.width, ask.nameWidth);
	return { x: centre.x - width / 2, y: centre.y - ask.height / 2, width, height: ask.height };
}

function isFree(ask: TSpotAsk, centre: TPoint): boolean {
	const own = boxAround(ask, centre);
	const room: TBox = { x: own.x - ask.gapX, y: own.y - ask.gapY, width: own.width + ask.gapX * 2, height: own.height + ask.gapY * 2 };
	return !ask.parts.some((part) => boxesTouch(room, part.box)) && !ask.lines.some((line) => boxesTouch(room, line));
}

function isWhole(ask: TSpotAsk, centre: TPoint, view: TBox): boolean {
	const own = boxAround(ask, centre);
	return own.x >= view.x && own.y >= view.y && own.x + own.width <= view.x + view.width && own.y + own.height <= view.y + view.height;
}

/** What it goes next to when nothing was asked for: what's in this view that comes just before it along the flow, nearest the middle */
function anchorInView(ask: TSpotAsk, view: TBox): TPlacedThing | null {
	const middle = centreOf(view);
	const inView = ask.parts.filter((part) => boxesTouch(part.box, view));
	const distance = (part: TPlacedThing): number => Math.hypot(centreOf(part.box).x - middle.x, centreOf(part.box).y - middle.y);
	const before = inView.filter((part) => (flowFrom(ask.flow, part.flow) ?? -1) >= 0);
	const ranked = before.length > 0 ? before : inView.filter((part) => flowFrom(ask.flow, part.flow) != null);
	return [...ranked].sort((a, b) => Math.abs((a.flow?.rank ?? 0) - (ask.flow?.rank ?? 0)) - Math.abs((b.flow?.rank ?? 0) - (ask.flow?.rank ?? 0)) || distance(a) - distance(b))[0] ?? [...inView].sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

/** How wrong a spot this many columns and rows from what it goes next to would look */
function costOf(ask: TSpotAsk, anchor: TPlacedThing, column: number, row: number, centre: TPoint): number {
	const direction = flowFrom(ask.flow, anchor.flow);
	let cost = Math.abs(column) + Math.abs(row) * 1.25 + (row < 0 ? 0.5 : 0);
	if (direction === 1 || direction === -1) {
		// It lies on from what it goes next to, or before it, along the row
		cost += column * direction < 0 ? WRONG_SIDE : column === 0 ? 1.2 : 0;
	} else if (direction === 0) {
		// The same sort of thing stacks under it, as a row of branches does
		cost += column !== 0 ? 1 : row > 0 ? 0 : 0.5;
	} else if (ask.flow != null && anchor.flow != null) {
		// Another system altogether starts its own row
		cost += row === 0 ? WRONG_SIDE : 0;
	} else {
		cost += column < 0 ? 4 : 0;
	}
	for (const part of ask.parts) {
		const order = flowFrom(ask.flow, part.flow);
		if (order === 1 || order === -1) {
			const other = centreOf(part.box);
			const isSameRow = Math.abs(other.y - centre.y) < (part.box.height + ask.height) / 2 + ask.gapY;
			if (isSameRow && (centre.x - other.x) * order < 0) {
				cost += AGAINST_THE_FLOW;
			}
		}
	}
	return cost;
}

/** The best free spot around what it goes next to, or null when there's none whole in this view */
function spotBeside(ask: TSpotAsk, anchor: TPlacedThing, view: TBox): { point: TPoint; cost: number } | null {
	const stepX = Math.max(ask.width, ask.nameWidth) + ask.gapX;
	const stepY = ask.height + ask.gapY;
	const first = centreOf(anchor.box);
	// Just past the gap, as a spot right on it counts as touching
	const nearX = anchor.box.width / 2 + ask.gapX + Math.max(ask.width, ask.nameWidth) / 2 + 1;
	const nearY = anchor.box.height / 2 + ask.gapY + ask.height / 2 + 1;
	let best: { point: TPoint; cost: number } | null = null;
	for (let row = -REACH_ROWS; row <= REACH_ROWS; row++) {
		for (let column = -REACH_COLUMNS; column <= REACH_COLUMNS; column++) {
			if (column === 0 && row === 0) {
				continue;
			}
			const point = {
				x: first.x + (column === 0 ? 0 : Math.sign(column) * (nearX + (Math.abs(column) - 1) * stepX)),
				y: first.y + (row === 0 ? 0 : Math.sign(row) * (nearY + (Math.abs(row) - 1) * stepY))
			};
			if (isWhole(ask, point, view) && isFree(ask, point)) {
				const cost = costOf(ask, anchor, column, row, point);
				if (best == null || cost < best.cost) {
					best = { point, cost };
				}
			}
		}
	}
	return best;
}

/** No room further along the row: on to a new one under it, from where the row starts, as text wraps */
function spotOnNextRow(ask: TSpotAsk, anchor: TPlacedThing, view: TBox): TPoint | null {
	const width = Math.max(ask.width, ask.nameWidth);
	const inView = ask.parts.filter((part) => boxesTouch(part.box, view));
	const start = Math.max(view.x, Math.min(anchor.box.x, ...inView.map((part) => part.box.x))) + width / 2;
	const stepY = (ask.height + ask.gapY) / 2;
	for (let y = anchor.box.y + anchor.box.height + ask.gapY + ask.height / 2; y + ask.height / 2 <= view.y + view.height; y += stepY) {
		for (let x = start; x + width / 2 <= view.x + view.width; x += width + ask.gapX) {
			if (isFree(ask, { x, y })) {
				return { x, y };
			}
		}
	}
	return null;
}

/** Reading order across a view: along a row, then the next one down */
function spotAcross(ask: TSpotAsk, view: TBox): TPoint | null {
	const stepX = Math.max(ask.width, ask.nameWidth) + ask.gapX;
	const stepY = ask.height + ask.gapY;
	for (let y = view.y + ask.height / 2; y + ask.height / 2 <= view.y + view.height; y += stepY) {
		for (let x = view.x + ask.width / 2; x + ask.width / 2 <= view.x + view.width; x += stepX) {
			if (isFree(ask, { x, y })) {
				return { x, y };
			}
		}
	}
	return null;
}

/** The first part of all: towards the side its place along the flow says, so what comes before and after it have room */
function firstSpot(ask: TSpotAsk, view: TBox): TPoint {
	const along = ask.flow?.along ?? 0.25;
	const width = Math.max(ask.width, ask.nameWidth);
	const least = view.x + width / 2;
	const most = Math.max(least, view.x + view.width - width / 2);
	return { x: Math.min(most, Math.max(least, view.x + view.width * (0.12 + along * 0.7))), y: view.y + view.height * 0.42 };
}

/**
 * A spot a careful person would pick for a part they didn't place by hand: beside what's selected or was placed last, along the
 * way the system runs, in free space, whole in view. With no room in any view, it lands beside the rest, past everything, and
 * `isInView` says so.
 */
export function findSpot(ask: TSpotAsk): TPoint & { isInView: boolean } {
	const views = ask.views;
	const widest = views.at(-1);
	if (widest == null) {
		return { x: 0, y: 0, isInView: false };
	}
	if (ask.parts.length === 0) {
		const view = views.find((one) => one.width >= ask.width && one.height >= ask.height) ?? widest;
		return { ...firstSpot(ask, view), isInView: view.width >= ask.width && view.height >= ask.height };
	}
	for (const view of views) {
		const anchor = ask.anchor != null && boxesTouch(ask.anchor.box, widest) ? ask.anchor : anchorInView(ask, widest);
		const beside = anchor != null ? spotBeside(ask, anchor, view) : null;
		const spot = (beside != null && beside.cost < WRONG_SIDE ? beside.point : null) ?? (anchor != null ? spotOnNextRow(ask, anchor, view) : null) ?? beside?.point ?? spotAcross(ask, view);
		if (spot != null) {
			return { ...spot, isInView: true };
		}
	}
	const right = Math.max(...ask.parts.map((part) => part.box.x + part.box.width));
	const anchor = ask.anchor ?? ask.parts[ask.parts.length - 1];
	const y = anchor != null ? centreOf(anchor.box).y : 0;
	const clear = { x: right + ask.gapX + ask.width / 2, y };
	for (let tries = 0; tries < 40 && !isFree(ask, clear); tries++) {
		clear.y += ask.height + ask.gapY;
	}
	return { ...clear, isInView: false };
}
