import type { TBox, TPoint } from './camera';
import type { TSide } from './geometry';

/** Where a route leaves or reaches a part. A null side is a free end, such as the cursor. */
export interface TAnchor {
	x: number;
	y: number;
	side: TSide | null;
}

/** How far a route leaves a port straight before it may turn, in millimetres */
const STUB = 30;

const DIRECTIONS: Record<TSide, TPoint> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

/** A square route between two anchors. Plain on purpose: it doesn't try to avoid anything. */
export function autoRoute(a: TAnchor, b: TAnchor): TPoint[] {
	const dirA = a.side != null ? DIRECTIONS[a.side] : null;
	const dirB = b.side != null ? DIRECTIONS[b.side] : null;
	const start = dirA != null ? { x: a.x + dirA.x * STUB, y: a.y + dirA.y * STUB } : { x: a.x, y: a.y };
	const end = dirB != null ? { x: b.x + dirB.x * STUB, y: b.y + dirB.y * STUB } : { x: b.x, y: b.y };
	const isStraight = (a.x === b.x || a.y === b.y) && facesTowards(a, b) && facesTowards(b, a);
	if (isStraight) {
		return [point(a), point(b)];
	}
	const startsSideways = dirA != null ? dirA.y === 0 : Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
	const endsSideways = dirB != null ? dirB.y === 0 : startsSideways;

	const middle: TPoint[] = [];
	if (startsSideways && endsSideways) {
		const facing = dirA != null && dirB != null && dirA.x === dirB.x ? (dirA.x > 0 ? Math.max(start.x, end.x) : Math.min(start.x, end.x)) : null;
		const isBlocked = dirA != null && dirB != null && dirA.x !== dirB.x && (end.x - start.x) * dirA.x < 0;
		if (isBlocked) {
			const midY = (start.y + end.y) / 2;
			middle.push({ x: start.x, y: midY }, { x: end.x, y: midY });
		} else {
			const midX = facing ?? (start.x + end.x) / 2;
			middle.push({ x: midX, y: start.y }, { x: midX, y: end.y });
		}
	} else if (!startsSideways && !endsSideways) {
		const facing = dirA != null && dirB != null && dirA.y === dirB.y ? (dirA.y > 0 ? Math.max(start.y, end.y) : Math.min(start.y, end.y)) : null;
		const isBlocked = dirA != null && dirB != null && dirA.y !== dirB.y && (end.y - start.y) * dirA.y < 0;
		if (isBlocked) {
			const midX = (start.x + end.x) / 2;
			middle.push({ x: midX, y: start.y }, { x: midX, y: end.y });
		} else {
			const midY = facing ?? (start.y + end.y) / 2;
			middle.push({ x: start.x, y: midY }, { x: end.x, y: midY });
		}
	} else if (startsSideways) {
		middle.push({ x: end.x, y: start.y });
	} else {
		middle.push({ x: start.x, y: end.y });
	}
	return simplifyRoute([point(a), start, ...middle, end, point(b)]);
}

function point(anchor: TAnchor): TPoint {
	return { x: anchor.x, y: anchor.y };
}

function facesTowards(from: TAnchor, to: TAnchor): boolean {
	if (from.side == null) {
		return true;
	}
	const direction = DIRECTIONS[from.side];
	return (to.x - from.x) * direction.x + (to.y - from.y) * direction.y > 0;
}

/** Without repeated points and without points in the middle of a straight line. The ends always stay. */
export function simplifyRoute(route: TPoint[], tolerance = 0.25): TPoint[] {
	const distinct: TPoint[] = [];
	for (const next of route) {
		const last = distinct.at(-1);
		if (last == null || Math.abs(last.x - next.x) > tolerance || Math.abs(last.y - next.y) > tolerance) {
			distinct.push(next);
		}
	}
	const finalPoint = route.at(-1);
	if (finalPoint != null && distinct.length > 0) {
		distinct[distinct.length - 1] = finalPoint;
	}
	const simple: TPoint[] = [];
	for (let index = 0; index < distinct.length; index++) {
		const previous = simple.at(-1);
		const current = distinct[index] as TPoint;
		const next = distinct[index + 1];
		const isSameLine =
			previous != null &&
			next != null &&
			((Math.abs(previous.x - current.x) <= tolerance && Math.abs(current.x - next.x) <= tolerance) ||
				(Math.abs(previous.y - current.y) <= tolerance && Math.abs(current.y - next.y) <= tolerance));
		if (!isSameLine) {
			simple.push(current);
		}
	}
	return simple;
}

/**
 * A route keeps its shape when a port moves: the point after the port follows it on one axis, so only the segment touching
 * the moved port stretches. A straight route gains two bends in the middle.
 */
export function stretchStart(route: TPoint[], next: TPoint): TPoint[] {
	const [first, second, third] = route;
	if (first == null || second == null) {
		return [next];
	}
	if (first.x === next.x && first.y === next.y) {
		return route;
	}
	const isSideways = isHorizontal(first, second);
	if (third == null) {
		const isStillStraight = isSideways ? next.y === second.y : next.x === second.x;
		if (isStillStraight) {
			return [next, second];
		}
		if (isSideways) {
			const midX = (next.x + second.x) / 2;
			return [next, { x: midX, y: next.y }, { x: midX, y: second.y }, second];
		}
		const midY = (next.y + second.y) / 2;
		return [next, { x: next.x, y: midY }, { x: second.x, y: midY }, second];
	}
	const follower = isSideways ? { x: second.x, y: next.y } : { x: next.x, y: second.y };
	return [next, follower, ...route.slice(2)];
}

export function stretchEnd(route: TPoint[], next: TPoint): TPoint[] {
	return stretchStart([...route].reverse(), next).reverse();
}

export function translateRoute(route: TPoint[], dx: number, dy: number): TPoint[] {
	return route.map((point) => ({ x: point.x + dx, y: point.y + dy }));
}

/** The route with both ends on their ports, whatever moved them, and a fresh route when it has none */
export function fitRoute(route: TPoint[], a: TAnchor, b: TAnchor): TPoint[] {
	if (route.length < 2) {
		return autoRoute(a, b);
	}
	return stretchEnd(stretchStart(route, point(a)), point(b));
}

function isHorizontal(a: TPoint, b: TPoint): boolean {
	return Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
}

export function segmentIsHorizontal(route: TPoint[], segment: number): boolean {
	return isHorizontal(route[segment] as TPoint, route[segment + 1] as TPoint);
}

/**
 * Moves one segment across its own direction. A segment touching a port must keep that port where it is, so a short stub
 * stays at the port and the rest of the segment moves. Returns the route and the index the segment now has.
 */
export function withMovableSegment(route: TPoint[], segment: number): { route: TPoint[]; segment: number } {
	const from = route[segment] as TPoint;
	const to = route[segment + 1] as TPoint;
	const isSideways = isHorizontal(from, to);
	const length = isSideways ? to.x - from.x : to.y - from.y;
	const stub = Math.sign(length) * Math.min(STUB, Math.abs(length) / 3);
	const stubPoint = (origin: TPoint, sign: number): TPoint => (isSideways ? { x: origin.x + stub * sign, y: origin.y } : { x: origin.x, y: origin.y + stub * sign });

	// Each stub point goes in twice: one stays on the line, and the other leaves with the moved segment
	let next = route;
	let index = segment;
	if (segment === route.length - 2) {
		const stubbed = stubPoint(to, -1);
		next = [...next.slice(0, index + 1), stubbed, stubbed, to];
	}
	if (segment === 0) {
		const stubbed = stubPoint(from, 1);
		next = [from, stubbed, stubbed, ...next.slice(1)];
		index += 2;
	}
	return { route: next, segment: index };
}

export function moveSegment(route: TPoint[], segment: number, coordinate: number): TPoint[] {
	const isSideways = isHorizontal(route[segment] as TPoint, route[segment + 1] as TPoint);
	return route.map((point, index) => {
		if (index !== segment && index !== segment + 1) {
			return point;
		}
		return isSideways ? { x: point.x, y: coordinate } : { x: coordinate, y: point.y };
	});
}

/** The nearest point on a route, and which segment it lies on */
export function nearestOnRoute(route: TPoint[], target: TPoint): { point: TPoint; segment: number; distance: number; along: number } | null {
	let best: { point: TPoint; segment: number; distance: number; along: number } | null = null;
	let travelled = 0;
	for (let index = 0; index < route.length - 1; index++) {
		const from = route[index] as TPoint;
		const to = route[index + 1] as TPoint;
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const lengthSquared = dx * dx + dy * dy;
		const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((target.x - from.x) * dx + (target.y - from.y) * dy) / lengthSquared));
		const point = { x: from.x + dx * t, y: from.y + dy * t };
		const distance = Math.hypot(point.x - target.x, point.y - target.y);
		if (best == null || distance < best.distance) {
			best = { point, segment: index, distance, along: travelled + Math.sqrt(lengthSquared) * t };
		}
		travelled += Math.sqrt(lengthSquared);
	}
	return best;
}

export function routeLength(route: TPoint[]): number {
	let length = 0;
	for (let index = 1; index < route.length; index++) {
		const from = route[index - 1] as TPoint;
		const to = route[index] as TPoint;
		length += Math.hypot(to.x - from.x, to.y - from.y);
	}
	return length;
}

export function routeBox(route: TPoint[]): TBox {
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const { x, y } of route) {
		left = Math.min(left, x);
		top = Math.min(top, y);
		right = Math.max(right, x);
		bottom = Math.max(bottom, y);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Two routes from cutting one at `cut`, for a part spliced into a connection */
export function splitRoute(route: TPoint[], segment: number, cut: TPoint): [TPoint[], TPoint[]] {
	return [simplifyRoute([...route.slice(0, segment + 1), cut]), simplifyRoute([cut, ...route.slice(segment + 1)])];
}

/** An SVG path with softly rounded corners. `scale` turns route units into the path's units. */
export function routePath(route: TPoint[], scale = 1, radius = 6): string {
	const first = route[0];
	if (first == null) {
		return '';
	}
	const fmt = (value: number): string => (Math.round(value * scale * 100) / 100).toString();
	let path = `M${fmt(first.x)} ${fmt(first.y)}`;
	for (let index = 1; index < route.length; index++) {
		const current = route[index] as TPoint;
		const next = route[index + 1];
		if (next == null) {
			path += `L${fmt(current.x)} ${fmt(current.y)}`;
			break;
		}
		const previous = route[index - 1] as TPoint;
		const inLength = Math.hypot(current.x - previous.x, current.y - previous.y);
		const outLength = Math.hypot(next.x - current.x, next.y - current.y);
		const corner = Math.min(radius, inLength / 2, outLength / 2);
		if (corner < 0.5) {
			path += `L${fmt(current.x)} ${fmt(current.y)}`;
			continue;
		}
		const inX = current.x - ((current.x - previous.x) / inLength) * corner;
		const inY = current.y - ((current.y - previous.y) / inLength) * corner;
		const outX = current.x + ((next.x - current.x) / outLength) * corner;
		const outY = current.y + ((next.y - current.y) / outLength) * corner;
		path += `L${fmt(inX)} ${fmt(inY)}Q${fmt(current.x)} ${fmt(current.y)} ${fmt(outX)} ${fmt(outY)}`;
	}
	return path;
}
