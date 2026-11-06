import type { TPoint } from './camera';

/** Parallel lines keep this far apart on screen, in pixels */
const LANE_PIXELS = 4.5;
/** So far out, a bundle can't take that much room */
const LANE_PIXELS_FAR = 3.5;
const FAR_ZOOM = 0.2;
/** How far a line goes straight from a port before it steps aside into its lane, in pixels */
const JOG_PIXELS = 14;
/** Lines sharing less than this on screen aren't parallel */
const SHARED_PIXELS = 8;

/** One way to draw a route, with its stretches moved aside from those of other routes */
export interface TLanes {
	/** The line as drawn */
	drawn: TPoint[];
	/** The route's own points as drawn, one for one, so its bends can be taken hold of where they appear */
	bends: TPoint[];
	/** Which of the route's segments each drawn segment belongs to */
	segmentOf: number[];
}

interface TStretch {
	route: number;
	segment: number;
	at: number;
	from: number;
	to: number;
	/** Where the line goes on either side, so bundles leave and arrive without crossing themselves */
	lean: number;
}

/** The route as it is, for a route that shares its way with no other */
export function plainLanes(route: TPoint[]): TLanes {
	return { drawn: route, bends: route, segmentOf: route.slice(1).map((_, index) => index) };
}

/**
 * Connections are often drawn along one line, and a person's bends are never moved, so they're spread at draw time: stretches
 * running together take lanes side by side, a set distance apart on screen. `widths` is each route's real width in
 * millimetres, for when lines are thick enough to need more than that.
 */
export function workOutLanes(routes: TPoint[][], widths: (number | null)[], zoom: number): TLanes[] {
	const spacing = (zoom < FAR_ZOOM ? LANE_PIXELS_FAR : LANE_PIXELS) / zoom;
	const offsets = routes.map((route) => route.slice(1).map(() => 0));
	offsetStretches(stretchesOf(routes, true), spacing, zoom, widths, offsets);
	offsetStretches(stretchesOf(routes, false), spacing, zoom, widths, offsets);
	return routes.map((route, index) => drawnWith(route, offsets[index] as number[], zoom));
}

function stretchesOf(routes: TPoint[][], isHorizontal: boolean): TStretch[] {
	const stretches: TStretch[] = [];
	routes.forEach((route, routeIndex) => {
		for (let segment = 0; segment < route.length - 1; segment++) {
			const a = route[segment] as TPoint;
			const b = route[segment + 1] as TPoint;
			const isSquare = isHorizontal ? a.y === b.y : a.x === b.x;
			if (!isSquare || (a.x === b.x && a.y === b.y)) {
				continue;
			}
			const before = route[segment - 1] ?? a;
			const after = route[segment + 2] ?? b;
			stretches.push({
				route: routeIndex,
				segment,
				at: isHorizontal ? a.y : a.x,
				from: isHorizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y),
				to: isHorizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y),
				lean: isHorizontal ? before.y + after.y : before.x + after.x
			});
		}
	});
	return stretches.sort((a, b) => a.at - b.at);
}

function offsetStretches(stretches: TStretch[], spacing: number, zoom: number, widths: (number | null)[], offsets: number[][]): void {
	const least = SHARED_PIXELS / zoom;
	let start = 0;
	for (let index = 1; index <= stretches.length; index++) {
		const next = stretches[index];
		// Lines closer than a lane can't be told apart either, so they count as running together
		if (next != null && next.at - (stretches[index - 1] as TStretch).at < spacing * 0.8) {
			continue;
		}
		if (index - start > 1) {
			offsetBundle(stretches.slice(start, index), spacing, least, widths, offsets);
		}
		start = index;
	}
}

function offsetBundle(bundle: TStretch[], spacing: number, least: number, widths: (number | null)[], offsets: number[][]): void {
	const sorted = [...bundle].sort((a, b) => a.lean - b.lean || a.route - b.route);
	const lanes: TStretch[][] = [];
	const laneOf = new Map<TStretch, number>();
	for (const stretch of sorted) {
		let lane = lanes.findIndex((held) => held.every((other) => Math.min(stretch.to, other.to) - Math.max(stretch.from, other.from) < least));
		if (lane < 0) {
			lane = lanes.length;
			lanes.push([]);
		}
		(lanes[lane] as TStretch[]).push(stretch);
		laneOf.set(stretch, lane);
	}
	if (lanes.length < 2) {
		return;
	}
	const middle = bundle.reduce((total, stretch) => total + stretch.at, 0) / bundle.length;
	const widest = Math.max(0, ...bundle.map((stretch) => widths[stretch.route] ?? 0));
	const step = Math.max(spacing, widest + spacing / 2);
	for (const stretch of bundle) {
		const position = middle + ((laneOf.get(stretch) as number) - (lanes.length - 1) / 2) * step;
		(offsets[stretch.route] as number[])[stretch.segment] = position - stretch.at;
	}
}

function drawnWith(route: TPoint[], offsets: number[], zoom: number): TLanes {
	if (offsets.every((offset) => offset === 0)) {
		return plainLanes(route);
	}
	const bends = route.map((point) => ({ ...point }));
	offsets.forEach((offset, segment) => {
		if (offset === 0) {
			return;
		}
		const a = route[segment] as TPoint;
		const b = route[segment + 1] as TPoint;
		const isHorizontal = a.y === b.y;
		for (const index of [segment, segment + 1]) {
			if (index > 0 && index < route.length - 1) {
				const point = bends[index] as TPoint;
				if (isHorizontal) {
					point.y += offset;
				} else {
					point.x += offset;
				}
			}
		}
	});
	const jog = JOG_PIXELS / zoom;
	const drawn: TPoint[] = [];
	const segmentOf: number[] = [];
	route.forEach((_, index) => {
		const point = bends[index] as TPoint;
		const isFirst = index === 0;
		const isLast = index === route.length - 1;
		if (isLast && (offsets[index - 1] ?? 0) !== 0) {
			// The last stretch sits in a lane, but a port stays where it is
			const previous = route[index - 1] as TPoint;
			const offset = offsets[index - 1] as number;
			const isHorizontal = previous.y === point.y;
			const room = Math.min(jog, Math.hypot(point.x - previous.x, point.y - previous.y) / 3);
			const back = isHorizontal ? { x: point.x - Math.sign(point.x - previous.x) * room, y: point.y } : { x: point.x, y: point.y - Math.sign(point.y - previous.y) * room };
			drawn.push(isHorizontal ? { x: back.x, y: back.y + offset } : { x: back.x + offset, y: back.y }, back);
			segmentOf.push(index - 1, index - 1);
		}
		drawn.push(point);
		if (isFirst && (offsets[0] ?? 0) !== 0) {
			const next = route[1] as TPoint;
			const offset = offsets[0] as number;
			const isHorizontal = next.y === point.y;
			const room = Math.min(jog, Math.hypot(point.x - next.x, point.y - next.y) / 3);
			const out = isHorizontal ? { x: point.x + Math.sign(next.x - point.x) * room, y: point.y } : { x: point.x, y: point.y + Math.sign(next.y - point.y) * room };
			drawn.push(out, isHorizontal ? { x: out.x, y: out.y + offset } : { x: out.x + offset, y: out.y });
			segmentOf.push(0, 0);
		}
		if (!isLast) {
			segmentOf.push(index);
		}
	});
	return { drawn, bends, segmentOf };
}
