import type { TPoint } from './camera';
import type { TPartShape, TShapePort, TSide } from './geometry';
import { placementPoint, shapeScale, sideOfPort } from './geometry';

/** A press at most this close to a ring starts a connection, on a part with plenty of room */
export const PORT_REACH_PIXELS = 9;
/** A press box has at least this size on screen, as a tiny part still takes a press */
export const TINY_PART_PIXELS = 16;

/** Rings on the part stay this far apart */
const RING_PITCH = 11;
/** Rings stepped outside stay this far apart, a little wider as they have no drawing to line up with */
const STEPPED_PITCH = 13;
/** How far outside the press box a stepped ring's middle sits */
const STEPPED_OUT = 12;
const STEPPED_REACH = 6.5;
/** The least share of a part that stays free to grab, or its rings step outside. Most of a part has to mean "move it". */
const FREE_SHARE = 0.6;
/** With both sides under this, a part is too small to hold a ring and a grab */
const LEAST_ROOM = 24;
const REACH_TRIES = [PORT_REACH_PIXELS, 7.5, 6, 5];
/** On a part this small, a ring takes a press no further than it's drawn */
const SMALL_PART = 120;
const SMALL_REACH_TRIES = [6, 5];

/** One port's ring: where it's drawn, and where the port really is, in pixels from the part's top-left */
export interface TPortSpot {
	shapePort: TShapePort;
	side: TSide;
	x: number;
	y: number;
	realX: number;
	realY: number;
	/** The ring moved from its port, so a hairline joins them */
	isMoved: boolean;
}

/**
 * Where a part's rings sit at a zoom. A part's body moves it and a ring wires it, so most of a part has to stay free to grab.
 * Rings sit on their real ports while they can be told apart there and leave that much free. If some crowd, they spread where
 * they are, along what's free. If that doesn't fit, all of them step outside the part, where they can be pressed, and the whole
 * part moves it.
 */
export interface TPortLayout {
	isStepped: boolean;
	/** How close to a ring a press takes it, in pixels */
	reach: number;
	radius: number;
	spots: TPortSpot[];
	/** How far past the press box any ring reaches, in pixels */
	overhang: number;
}

const layouts = new WeakMap<TPartShape, Map<string, TPortLayout>>();

export function portLayout(shape: TPartShape, rotation: number, zoom: number): TPortLayout {
	let known = layouts.get(shape);
	if (known == null) {
		known = new Map();
		layouts.set(shape, known);
	}
	const key = `${String(rotation % 4)}:${String(zoom)}`;
	const cached = known.get(key);
	if (cached != null) {
		return cached;
	}
	// A view only ever needs a few at once, and zoom takes any value
	if (known.size > 8) {
		known.clear();
	}
	const layout = workOutLayout(shape, rotation, zoom);
	known.set(key, layout);
	return layout;
}

interface TRoom {
	width: number;
	height: number;
	/** The press box, in the same pixels */
	left: number;
	top: number;
	right: number;
	bottom: number;
}

function workOutLayout(shape: TPartShape, rotation: number, zoom: number): TPortLayout {
	const origin = { canvasId: '', partId: '', x: 0, y: 0, rotation, frameId: null, groupId: null, label: null };
	const scale = shapeScale(shape, zoom) * zoom;
	const isSideways = rotation % 2 === 1;
	const width = (isSideways ? shape.height : shape.width) * scale;
	const height = (isSideways ? shape.width : shape.height) * scale;
	const pressWidth = Math.max(width, TINY_PART_PIXELS);
	const pressHeight = Math.max(height, TINY_PART_PIXELS);
	const room: TRoom = { width, height, left: (width - pressWidth) / 2, top: (height - pressHeight) / 2, right: (width + pressWidth) / 2, bottom: (height + pressHeight) / 2 };
	const reals = shape.ports.map((shapePort) => {
		const point = placementPoint(origin, shape, zoom, shapePort);
		return { shapePort, side: sideOfPort(origin, shape, shapePort), x: point.x * zoom, y: point.y * zoom };
	});
	if (reals.length === 0) {
		return { isStepped: false, reach: PORT_REACH_PIXELS, radius: 4, spots: [], overhang: 0 };
	}
	if (Math.max(width, height) >= LEAST_ROOM) {
		const spread = spreadInPlace(reals, room);
		if (spread != null) {
			const nearest = leastGap(spread);
			for (const tried of Math.min(pressWidth, pressHeight) < SMALL_PART ? SMALL_REACH_TRIES : REACH_TRIES) {
				const reach = Math.min(tried, nearest / 2);
				// A press on a port counts as well as one on its ring, so both have to leave the part free
				if (freeShare([...spread, ...reals], room, reach) >= FREE_SHARE) {
					return { isStepped: false, reach, radius: Math.min(4, Math.max(3, nearest / 2 - 1)), spots: toSpots(reals, spread), overhang: reach };
				}
			}
		}
	}
	const stepped = stepOutside(reals, room);
	return { isStepped: true, reach: STEPPED_REACH, radius: 4, spots: toSpots(reals, stepped), overhang: overhangOf(stepped, room) + STEPPED_REACH };
}

function toSpots(reals: { shapePort: TShapePort; side: TSide; x: number; y: number }[], rings: TPoint[]): TPortSpot[] {
	return reals.map((real, index) => {
		const ring = rings[index] as TPoint;
		return { shapePort: real.shapePort, side: real.side, x: ring.x, y: ring.y, realX: real.x, realY: real.y, isMoved: Math.hypot(ring.x - real.x, ring.y - real.y) > 1.5 };
	});
}

function leastGap(points: TPoint[]): number {
	let least = Infinity;
	for (let a = 0; a < points.length; a++) {
		for (let b = a + 1; b < points.length; b++) {
			least = Math.min(least, Math.hypot((points[a] as TPoint).x - (points[b] as TPoint).x, (points[a] as TPoint).y - (points[b] as TPoint).y));
		}
	}
	return least;
}

/** Rings too close together push apart along the side they're on. Null when that takes them off the part. */
function spreadInPlace(reals: { side: TSide; x: number; y: number }[], room: TRoom): TPoint[] | null {
	const rings = reals.map(({ x, y }) => ({ x, y }));
	for (let round = 0; round < 24; round++) {
		let isSettled = true;
		for (let a = 0; a < rings.length; a++) {
			for (let b = a + 1; b < rings.length; b++) {
				const ringA = rings[a] as TPoint;
				const ringB = rings[b] as TPoint;
				const gap = Math.hypot(ringA.x - ringB.x, ringA.y - ringB.y);
				if (gap >= RING_PITCH - 0.01) {
					continue;
				}
				isSettled = false;
				const isAlongX = (reals[a] as { side: TSide }).side === 'top' || (reals[a] as { side: TSide }).side === 'bottom';
				const push = (RING_PITCH - gap) / 2 + 0.01;
				const isAFirst = isAlongX ? ringA.x < ringB.x || (ringA.x === ringB.x && a < b) : ringA.y < ringB.y || (ringA.y === ringB.y && a < b);
				if (isAlongX) {
					ringA.x += isAFirst ? -push : push;
					ringB.x += isAFirst ? push : -push;
				} else {
					ringA.y += isAFirst ? -push : push;
					ringB.y += isAFirst ? push : -push;
				}
			}
		}
		if (isSettled) {
			break;
		}
	}
	const slack = 3;
	const isOnPart = rings.every((ring) => ring.x >= room.left - slack && ring.x <= room.right + slack && ring.y >= room.top - slack && ring.y <= room.bottom + slack);
	return isOnPart && leastGap(rings) >= RING_PITCH - 0.5 ? rings : null;
}

/** The share of the press box further than `reach` from every ring */
function freeShare(rings: TPoint[], room: TRoom, reach: number): number {
	const samples = 10;
	let free = 0;
	for (let column = 0; column < samples; column++) {
		for (let row = 0; row < samples; row++) {
			const x = room.left + ((room.right - room.left) * (column + 0.5)) / samples;
			const y = room.top + ((room.bottom - room.top) * (row + 0.5)) / samples;
			if (rings.every((ring) => Math.hypot(ring.x - x, ring.y - y) > reach)) {
				free += 1;
			}
		}
	}
	return free / (samples * samples);
}

/** Each side's rings in a row just outside the press box, in their order, centred on where their ports are */
function stepOutside(reals: { side: TSide; x: number; y: number }[], room: TRoom): TPoint[] {
	const rings: TPoint[] = reals.map(() => ({ x: 0, y: 0 }));
	for (const side of ['top', 'right', 'bottom', 'left'] as TSide[]) {
		const isAlongX = side === 'top' || side === 'bottom';
		const onSide = reals.flatMap((real, index) => (real.side === side ? [{ index, along: isAlongX ? real.x : real.y }] : [])).sort((a, b) => a.along - b.along || a.index - b.index);
		if (onSide.length === 0) {
			continue;
		}
		const middle = onSide.reduce((total, one) => total + one.along, 0) / onSide.length;
		onSide.forEach((one, order) => {
			const along = middle + (order - (onSide.length - 1) / 2) * STEPPED_PITCH;
			const ring = rings[one.index] as TPoint;
			if (isAlongX) {
				ring.x = along;
				ring.y = side === 'top' ? room.top - STEPPED_OUT : room.bottom + STEPPED_OUT;
			} else {
				ring.y = along;
				ring.x = side === 'left' ? room.left - STEPPED_OUT : room.right + STEPPED_OUT;
			}
		});
	}
	return rings;
}

function overhangOf(rings: TPoint[], room: TRoom): number {
	let most = 0;
	for (const ring of rings) {
		most = Math.max(most, room.left - ring.x, ring.x - room.right, room.top - ring.y, ring.y - room.bottom);
	}
	return most;
}
