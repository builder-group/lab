import type { TBox, TPoint } from './camera';
import type { TSide } from './geometry';
import { autoRoute, simplifyRoute, type TAnchor } from './routes';

/** How far a route keeps from a part it goes around, in millimetres, when there's room to */
const CLEARANCE = 14;
/** How close it may come when that's the only way through. A closer pass costs more, but a wall here sent routes around whole rows. */
const LEAST_CLEARANCE = 4;
/** What a stretch costs, times its length, close by a part and across a name that isn't its own */
const NEAR_COST = 2.5;
const NAME_COST = 12;
/** How close a plain route may pass a part and still be left alone */
const NEAR_MISS = 4;
/** A bend costs as much as this much extra length, so routes stay simple */
const BEND_COST = 60;
/** Parts further than this from the straight way between the ends don't enter the first try */
const NEARBY = 400;
const MAX_STEPS = 80000;
/** Wide of a part, a stretch running along it still costs a little more, so a long run stands off it, with room for what runs beside it */
const WIDE_CLEARANCE = 32;
const WIDE_COST = 1.5;
/** A plain route with a stretch this long by a part goes around it instead, as it would read as hugging it */
const HUG_LENGTH = 90;
/** A stretch across a part it can't avoid costs this many times its length, so the route spends as little there as it can */
const INSIDE_COST = 12;

const AREA_CELL = 200;

const DIRECTIONS: Record<TSide, TPoint> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
const STEPS: TPoint[] = [DIRECTIONS.right, DIRECTIONS.bottom, DIRECTIONS.left, DIRECTIONS.top];

export interface TRouteEnd extends TAnchor {
	/** The part this end is on, with what else other routes keep off, as it's among the boxes they go around */
	own: TBox | null;
	/** The part alone, which this route has to leave. Without it, `own` is the part. */
	body?: TBox | null;
	/** Where its name stands, which a route from it may pass over */
	name?: TBox | null;
}

function inflate(box: TBox, by: number): TBox {
	return { x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 };
}

/** Whether a straight, square segment passes through a box's inside. Running along its edge is fine. */
function crosses(ax: number, ay: number, bx: number, by: number, box: TBox): boolean {
	const left = Math.min(ax, bx);
	const right = Math.max(ax, bx);
	const top = Math.min(ay, by);
	const bottom = Math.max(ay, by);
	return right > box.x && left < box.x + box.width && bottom > box.y && top < box.y + box.height;
}

/**
 * Whether a route stays off the parts. Its first and last segments leave their own part, so that part doesn't count against
 * them. A segment that isn't square is left out: it isn't a route this file drew.
 */
export function routeIsClear(route: TPoint[], boxes: TBox[], from: TBox | null, to: TBox | null, margin = NEAR_MISS): boolean {
	const last = route.length - 2;
	for (let index = 0; index <= last; index++) {
		const a = route[index] as TPoint;
		const b = route[index + 1] as TPoint;
		for (const box of boxes) {
			if ((index === 0 && box === from) || (index === last && box === to)) {
				continue;
			}
			if (crosses(a.x, a.y, b.x, b.y, inflate(box, margin))) {
				return false;
			}
		}
	}
	return true;
}

/** The point a route reaches once it's out of its own part, going the way the port faces */
function outOf(end: TRouteEnd): { x: number; y: number } {
	const body = end.body ?? end.own;
	if (end.side == null || body == null) {
		return { x: end.x, y: end.y };
	}
	const { x, y, width, height } = body;
	switch (end.side) {
		case 'top':
			return { x: end.x, y: Math.min(y - CLEARANCE, end.y - CLEARANCE) };
		case 'bottom':
			return { x: end.x, y: Math.max(y + height + CLEARANCE, end.y + CLEARANCE) };
		case 'left':
			return { x: Math.min(x - CLEARANCE, end.x - CLEARANCE), y: end.y };
		case 'right':
			return { x: Math.max(x + width + CLEARANCE, end.x + CLEARANCE), y: end.y };
	}
}

function uniqueSorted(values: number[]): number[] {
	return [...new Set(values.map((value) => Math.round(value * 100) / 100))].sort((a, b) => a - b);
}

function directionIndex(side: TSide | null): number {
	return side == null ? -1 : side === 'right' ? 0 : side === 'bottom' ? 1 : side === 'left' ? 2 : 3;
}

/**
 * A square route from `a` to `b` around the parts, or null when there's none. It searches the lines along the parts' edges,
 * so it costs what's near the ends and not what's on the canvas, and prefers few bends over a short way.
 */
export function routeAround(a: TRouteEnd, b: TRouteEnd, boxes: TBox[], names: TBox[] = []): TPoint[] | null {
	const start = outOf(a);
	const end = outOf(b);
	const left = Math.min(start.x, end.x);
	const right = Math.max(start.x, end.x);
	const top = Math.min(start.y, end.y);
	const bottom = Math.max(start.y, end.y);
	const isNearby = (box: TBox): boolean => box.x + box.width > left - NEARBY && box.x < right + NEARBY && box.y + box.height > top - NEARBY && box.y < bottom + NEARBY;

	// A route doesn't go around its own part's name, only its own part
	const ownBodies = boxes.map((box) => (box === a.own ? (a.body ?? box) : box === b.own ? (b.body ?? box) : box));
	const nearby = ownBodies.filter(isNearby);
	const otherNames = names.filter((box) => box !== a.name && box !== b.name && isNearby(box));
	const path = search(a, b, start, end, nearby, otherNames) ?? (nearby.length < ownBodies.length ? search(a, b, start, end, ownBodies, otherNames) : null);
	return path != null ? simplifyRoute([{ x: a.x, y: a.y }, ...path, { x: b.x, y: b.y }]) : null;
}

function search(a: TRouteEnd, b: TRouteEnd, start: TPoint, end: TPoint, boxes: TBox[], names: TBox[]): TPoint[] | null {
	// A part the route starts or ends inside can't be gone around, so it leaves that part by the shortest way it can
	const isInside = (point: TPoint, box: TBox): boolean => point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height;
	const inflated = boxes.map((box) => inflate(box, LEAST_CLEARANCE - 0.01));
	const walls = inflated.filter((box) => !isInside(start, box) && !isInside(end, box));
	const leaving = inflated.filter((box) => isInside(start, box) || isInside(end, box));
	const nearParts = boxes.map((box) => inflate(box, CLEARANCE - 0.01));
	const nameBoxes = names.map((box) => inflate(box, LEAST_CLEARANCE));
	const wideParts = boxes.map((box) => inflate(box, WIDE_CLEARANCE - 0.01));
	const lines = [...walls, ...nearParts, ...wideParts, ...nameBoxes];
	const areas = new CostAreas();
	walls.forEach((box) => { areas.add(box, Infinity); });
	leaving.forEach((box) => { areas.add(box, INSIDE_COST); });
	nameBoxes.forEach((box) => { areas.add(box, NAME_COST); });
	nearParts.forEach((box) => { areas.add(box, NEAR_COST); });
	wideParts.forEach((box) => { areas.add(box, WIDE_COST); });
	const xs = uniqueSorted([start.x, end.x, ...lines.flatMap((box) => [box.x - 0.01, box.x + box.width + 0.01])]);
	const ys = uniqueSorted([start.y, end.y, ...lines.flatMap((box) => [box.y - 0.01, box.y + box.height + 0.01])]);
	const columns = xs.length;
	const rows = ys.length;
	const startX = xs.indexOf(Math.round(start.x * 100) / 100);
	const startY = ys.indexOf(Math.round(start.y * 100) / 100);
	const endX = xs.indexOf(Math.round(end.x * 100) / 100);
	const endY = ys.indexOf(Math.round(end.y * 100) / 100);
	const endDirection = b.side != null ? (directionIndex(b.side) + 2) % 4 : -1;

	const keyOf = (ix: number, iy: number, direction: number): number => (iy * columns + ix) * 4 + direction;
	const costs = new Map<number, number>();
	const cameFrom = new Map<number, number>();
	const heap = new MinHeap();
	const heuristic = (ix: number, iy: number): number => Math.abs((xs[ix] as number) - end.x) + Math.abs((ys[iy] as number) - end.y);

	const firstDirection = directionIndex(a.side);
	for (let direction = 0; direction < 4; direction++) {
		if (firstDirection >= 0 && direction !== firstDirection && (direction + 2) % 4 === firstDirection) {
			continue;
		}
		const bend = firstDirection >= 0 && direction !== firstDirection ? BEND_COST : 0;
		const key = keyOf(startX, startY, direction);
		costs.set(key, bend);
		heap.push(key, bend + heuristic(startX, startY));
	}

	let steps = 0;
	while (heap.size > 0 && steps < MAX_STEPS) {
		steps += 1;
		const key = heap.pop();
		const direction = key % 4;
		const cell = (key - direction) / 4;
		const ix = cell % columns;
		const iy = (cell - ix) / columns;
		const cost = costs.get(key) as number;
		if (ix === endX && iy === endY) {
			return pathFrom(key, cameFrom, xs, ys, columns);
		}
		for (let next = 0; next < 4; next++) {
			if ((next + 2) % 4 === direction) {
				continue;
			}
			const step = STEPS[next] as TPoint;
			const nx = ix + step.x;
			const ny = iy + step.y;
			if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) {
				continue;
			}
			const fromX = xs[ix] as number;
			const fromY = ys[iy] as number;
			const toX = xs[nx] as number;
			const toY = ys[ny] as number;
			const weight = areas.weightOf(fromX, fromY, toX, toY);
			if (weight === Infinity) {
				continue;
			}
			const length = Math.abs(toX - fromX) + Math.abs(toY - fromY);
			let nextCost = cost + length * weight + (next !== direction ? BEND_COST : 0);
			if (nx === endX && ny === endY && endDirection >= 0 && next !== endDirection) {
				nextCost += BEND_COST;
			}
			const nextKey = keyOf(nx, ny, next);
			if (nextCost < (costs.get(nextKey) ?? Infinity)) {
				costs.set(nextKey, nextCost);
				cameFrom.set(nextKey, key);
				heap.push(nextKey, nextCost + heuristic(nx, ny));
			}
		}
	}
	return null;
}

function pathFrom(endKey: number, cameFrom: Map<number, number>, xs: number[], ys: number[], columns: number): TPoint[] {
	const path: TPoint[] = [];
	let key: number | undefined = endKey;
	while (key != null) {
		const direction = key % 4;
		const cell = (key - direction) / 4;
		const ix = cell % columns;
		const iy = (cell - ix) / columns;
		path.push({ x: xs[ix] as number, y: ys[iy] as number });
		key = cameFrom.get(key);
	}
	return path.reverse();
}

/** Whether a route leaves this end the way its port faces. Doubling back would run over the part it's leaving. */
function leavesOutward(from: TPoint, to: TPoint, end: TRouteEnd): boolean {
	if (end.side == null || end.own == null) {
		return true;
	}
	const direction = DIRECTIONS[end.side];
	return (to.x - from.x) * direction.x + (to.y - from.y) * direction.y >= 0;
}

/** Whether a long stretch of it runs right beside a part, its own ends' parts included: past the stretches that leave and reach them, nothing excuses it */
function hugsAPart(route: TPoint[], boxes: TBox[]): boolean {
	for (let index = 1; index < route.length - 2; index++) {
		const a = route[index] as TPoint;
		const b = route[index + 1] as TPoint;
		if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= HUG_LENGTH && boxes.some((box) => crosses(a.x, a.y, b.x, b.y, inflate(box, CLEARANCE - 0.01)))) {
			return true;
		}
	}
	return false;
}

/** The plain square route when it stays off the parts, otherwise one that goes around them */
export function routeBetween(a: TRouteEnd, b: TRouteEnd, boxes: TBox[], names: TBox[] = []): TPoint[] {
	const plain = autoRoute(a, b);
	const isOutward = plain.length >= 2 && leavesOutward(plain[0] as TPoint, plain[1] as TPoint, a) && leavesOutward(plain.at(-1) as TPoint, plain.at(-2) as TPoint, b);
	const otherNames = names.filter((box) => box !== a.name && box !== b.name);
	return isOutward && routeIsClear(plain, [...boxes, ...otherNames], a.own, b.own) && !hugsAPart(plain, boxes) ? plain : (routeAround(a, b, boxes, names) ?? plain);
}

/** What a stretch costs per millimetre where it goes, found by where it is, as a search asks many thousands of times */
class CostAreas {
	private readonly cells = new Map<number, { box: TBox; weight: number }[]>();

	add(box: TBox, weight: number): void {
		const area = { box, weight };
		for (let column = Math.floor(box.x / AREA_CELL); column <= Math.floor((box.x + box.width) / AREA_CELL); column++) {
			for (let row = Math.floor(box.y / AREA_CELL); row <= Math.floor((box.y + box.height) / AREA_CELL); row++) {
				const key = column * 65536 + row;
				const cell = this.cells.get(key);
				if (cell != null) {
					cell.push(area);
				} else {
					this.cells.set(key, [area]);
				}
			}
		}
	}

	/** The dearest area a stretch passes through. Infinity for one it can't. */
	weightOf(ax: number, ay: number, bx: number, by: number): number {
		let weight = 1;
		for (let column = Math.floor(Math.min(ax, bx) / AREA_CELL); column <= Math.floor(Math.max(ax, bx) / AREA_CELL); column++) {
			for (let row = Math.floor(Math.min(ay, by) / AREA_CELL); row <= Math.floor(Math.max(ay, by) / AREA_CELL); row++) {
				for (const area of this.cells.get(column * 65536 + row) ?? []) {
					if (area.weight > weight && crosses(ax, ay, bx, by, area.box)) {
						weight = area.weight;
						if (weight === Infinity) {
							return weight;
						}
					}
				}
			}
		}
		return weight;
	}
}

class MinHeap {
	private readonly items: { key: number; rank: number }[] = [];

	get size(): number {
		return this.items.length;
	}

	push(key: number, rank: number): void {
		const { items } = this;
		items.push({ key, rank });
		let index = items.length - 1;
		while (index > 0) {
			const parent = (index - 1) >> 1;
			if ((items[parent] as { rank: number }).rank <= rank) {
				break;
			}
			items[index] = items[parent] as { key: number; rank: number };
			index = parent;
		}
		items[index] = { key, rank };
	}

	pop(): number {
		const { items } = this;
		const top = items[0] as { key: number; rank: number };
		const last = items.pop() as { key: number; rank: number };
		if (items.length > 0) {
			let index = 0;
			for (;;) {
				const leftChild = index * 2 + 1;
				const rightChild = leftChild + 1;
				if (leftChild >= items.length) {
					break;
				}
				const child = rightChild < items.length && (items[rightChild] as { rank: number }).rank < (items[leftChild] as { rank: number }).rank ? rightChild : leftChild;
				if ((items[child] as { rank: number }).rank >= last.rank) {
					break;
				}
				items[index] = items[child] as { key: number; rank: number };
				index = child;
			}
			items[index] = last;
		}
		return top.key;
	}
}
