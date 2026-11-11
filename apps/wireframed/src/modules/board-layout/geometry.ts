import type { BoardDimensions, BoardShape, Box, OutlinePoint } from './types';

/** Corner rounding of a plain board. */
export const BOARD_CORNER_MM = 6;
const MIN_OUTLINE_AREA = 100;

export interface ArchCutout {
	x0: number;
	x1: number;
	top: number;
	radius: number;
	openLeft: boolean;
	openRight: boolean;
}

export function archDefaults(shape: BoardShape, widthMm: number, heightMm: number) {
	const archWidthMm = Math.round(widthMm * (shape === 'wheel-arch-center' ? 0.65 : 0.5));
	const archHeightMm = Math.round(heightMm * 0.45);
	return { archWidthMm, archHeightMm, archCornerRadiusMm: Math.min(Math.round(archWidthMm * 0.7), archHeightMm), archInsetXMm: 0 };
}

/** The wheel-arch cut-out, measured on the board. A cut-out reaching an edge leaves that side open. */
export function archCutout(shape: BoardShape, dimensions: BoardDimensions): ArchCutout | null {
	if (shape === 'rectangle' || shape === 'custom') return null;
	const { widthMm: width, heightMm: height } = dimensions;
	const defaults = archDefaults(shape, width, height);
	const archWidth = Math.max(10, Math.min(dimensions.archWidthMm || defaults.archWidthMm, width));
	const archHeight = Math.max(10, Math.min(dimensions.archHeightMm || defaults.archHeightMm, height - 10));
	const inset = Math.max(0, dimensions.archInsetXMm ?? 0);
	let x0: number;
	let x1: number;
	if (shape === 'wheel-arch-left') {
		x0 = inset;
		x1 = Math.min(width, inset + archWidth);
	} else if (shape === 'wheel-arch-right') {
		x1 = width - inset;
		x0 = Math.max(0, x1 - archWidth);
	} else {
		x0 = (width - archWidth) / 2;
		x1 = (width + archWidth) / 2;
	}
	const openLeft = x0 <= 0.01;
	const openRight = x1 >= width - 0.01;
	const span = x1 - x0;
	const maxRadius = openLeft || openRight ? span : span / 2;
	const radius = Math.max(0, Math.min(dimensions.archCornerRadiusMm || defaults.archCornerRadiusMm, archHeight, maxRadius));
	return { x0, x1, top: height - archHeight, radius, openLeft, openRight };
}

/** A drawn outline, when the board has one worth using. */
export function outlineOf(shape: BoardShape, dimensions: BoardDimensions): OutlinePoint[] | null {
	if (shape !== 'custom') return null;
	const { outline } = dimensions;
	return outline && outline.length >= 3 ? outline : null;
}

function signedArea(points: OutlinePoint[]): number {
	let area = 0;
	points.forEach((point, index) => {
		const next = points[(index + 1) % points.length] as OutlinePoint;
		area += point.x * next.y - next.x * point.y;
	});
	return area / 2;
}

function cornerRadius(points: OutlinePoint[], index: number): number {
	const count = points.length;
	const corner = points[index] as OutlinePoint;
	const previous = points[(index - 1 + count) % count] as OutlinePoint;
	const next = points[(index + 1) % count] as OutlinePoint;
	const radius = Math.max(0, corner.r ?? 0);
	if (radius === 0) return 0;
	return Math.min(radius, Math.hypot(previous.x - corner.x, previous.y - corner.y) / 2, Math.hypot(next.x - corner.x, next.y - corner.y) / 2);
}

function towards(from: OutlinePoint, to: OutlinePoint, distance: number): OutlinePoint {
	const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
	return { x: from.x + ((to.x - from.x) / length) * distance, y: from.y + ((to.y - from.y) / length) * distance };
}

function outlinePath(points: OutlinePoint[]): string {
	const count = points.length;
	if (count < 3) return '';
	const round = (value: number) => Math.round(value * 100) / 100;
	const parts: string[] = [];
	points.forEach((corner, index) => {
		const radius = cornerRadius(points, index);
		if (radius <= 0) {
			parts.push(`${index === 0 ? 'M' : 'L'}${round(corner.x)},${round(corner.y)}`);
			return;
		}
		const start = towards(corner, points[(index - 1 + count) % count] as OutlinePoint, radius);
		const end = towards(corner, points[(index + 1) % count] as OutlinePoint, radius);
		parts.push(`${index === 0 ? 'M' : 'L'}${round(start.x)},${round(start.y)}`, `Q${round(corner.x)},${round(corner.y)} ${round(end.x)},${round(end.y)}`);
	});
	parts.push('Z');
	return parts.join(' ');
}

/** The board's shape as an SVG path, from its top left. */
export function boardPath(shape: BoardShape, dimensions: BoardDimensions): string {
	const outline = outlineOf(shape, dimensions);
	if (outline) return outlinePath(outline);
	const { widthMm: width, heightMm: height } = dimensions;
	const corner = Math.min(BOARD_CORNER_MM, width / 4, height / 4);
	const arch = archCutout(shape, dimensions);
	if (!arch) {
		return `M${corner},0 H${width - corner} Q${width},0 ${width},${corner} V${height - corner} Q${width},${height} ${width - corner},${height} H${corner} Q0,${height} 0,${height - corner} V${corner} Q0,0 ${corner},0 Z`;
	}
	const { x0, x1, top, radius } = arch;
	const parts = [`M${corner},0`, `H${width - corner}`, `Q${width},0 ${width},${corner}`];
	if (arch.openRight) parts.push(`V${top}`, `H${x0 + radius}`);
	else {
		parts.push(
			`V${height - corner}`,
			`Q${width},${height} ${width - corner},${height}`,
			`H${x1}`,
			`V${top + radius}`,
			`Q${x1},${top} ${x1 - radius},${top}`,
			`H${x0 + (arch.openLeft ? 0 : radius)}`
		);
	}
	if (arch.openLeft) parts.push('H0');
	else parts.push(`Q${x0},${top} ${x0},${top + radius}`, `V${height}`, `H${corner}`, `Q0,${height} 0,${height - corner}`);
	parts.push(`V${corner}`, `Q0,0 ${corner},0`, 'Z');
	return parts.join(' ');
}

export function boxesOverlap(a: Box, b: Box, tolerance = 0.01): boolean {
	return a.x < b.x + b.w - tolerance && a.x + a.w > b.x + tolerance && a.y < b.y + b.h - tolerance && a.y + a.h > b.y + tolerance;
}

function pointInside(x: number, y: number, polygon: OutlinePoint[]): boolean {
	let inside = false;
	for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
		const a = polygon[i] as OutlinePoint;
		const b = polygon[j] as OutlinePoint;
		if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
	}
	return inside;
}

function segmentCutsBox(from: OutlinePoint, to: OutlinePoint, box: Box): boolean {
	let enter = 0;
	let leave = 1;
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const clip = (delta: number, distance: number): boolean => {
		if (delta === 0) return distance > 0;
		const ratio = distance / delta;
		if (delta < 0) {
			if (ratio > leave) return false;
			if (ratio > enter) enter = ratio;
		} else {
			if (ratio < enter) return false;
			if (ratio < leave) leave = ratio;
		}
		return true;
	};
	if (!clip(-dx, from.x - box.x) || !clip(dx, box.x + box.w - from.x) || !clip(-dy, from.y - box.y) || !clip(dy, box.y + box.h - from.y)) return false;
	return leave - enter > 1e-9 && Math.hypot(dx, dy) * (leave - enter) > 1e-6;
}

/** Straight-edged version of an outline, cutting its rounded convex corners off. */
export function insetCorners(points: OutlinePoint[]): OutlinePoint[] {
	const count = points.length;
	const clockwise = signedArea(points) > 0;
	const corners: OutlinePoint[] = [];
	points.forEach((corner, index) => {
		const previous = points[(index - 1 + count) % count] as OutlinePoint;
		const next = points[(index + 1) % count] as OutlinePoint;
		const radius = cornerRadius(points, index);
		const turn = (corner.x - previous.x) * (next.y - corner.y) - (corner.y - previous.y) * (next.x - corner.x);
		const isConvex = clockwise ? turn > 0 : turn < 0;
		if (radius > 0 && isConvex) corners.push(towards(corner, previous, radius), towards(corner, next, radius));
		else corners.push({ x: corner.x, y: corner.y });
	});
	return corners;
}

function boxInsidePolygon(box: Box, polygon: OutlinePoint[]): boolean {
	const shrunk = { x: box.x + 0.05, y: box.y + 0.05, w: Math.max(0, box.w - 0.1), h: Math.max(0, box.h - 0.1) };
	const corners: [number, number][] = [
		[shrunk.x, shrunk.y],
		[shrunk.x + shrunk.w, shrunk.y],
		[shrunk.x + shrunk.w, shrunk.y + shrunk.h],
		[shrunk.x, shrunk.y + shrunk.h]
	];
	if (!corners.every(([x, y]) => pointInside(x, y, polygon))) return false;
	return !polygon.some((point, index) => segmentCutsBox(point, polygon[(index + 1) % polygon.length] as OutlinePoint, shrunk));
}

/** Whether any of a box lies on a shape. */
export function boxTouchesPolygon(box: Box, polygon: OutlinePoint[]): boolean {
	const corners: [number, number][] = [
		[box.x, box.y],
		[box.x + box.w, box.y],
		[box.x + box.w, box.y + box.h],
		[box.x, box.y + box.h]
	];
	if (corners.some(([x, y]) => pointInside(x, y, polygon))) return true;
	if (polygon.some((point) => point.x > box.x && point.x < box.x + box.w && point.y > box.y && point.y < box.y + box.h)) return true;
	return polygon.some((point, index) => segmentCutsBox(point, polygon[(index + 1) % polygon.length] as OutlinePoint, box));
}

export type FitProblem = 'off-board' | 'over-cutout';

/** Where a box sits badly on a board, if it does. */
export function fitProblem(box: Box, shape: BoardShape, dimensions: BoardDimensions): FitProblem | null {
	if (box.x < -0.01 || box.y < -0.01 || box.x + box.w > dimensions.widthMm + 0.01 || box.y + box.h > dimensions.heightMm + 0.01) return 'off-board';
	const outline = outlineOf(shape, dimensions);
	if (outline) return boxInsidePolygon(box, insetCorners(outline)) ? null : 'off-board';
	const arch = archCutout(shape, dimensions);
	return arch && boxesOverlap(box, { x: arch.x0, y: arch.top, w: arch.x1 - arch.x0, h: dimensions.heightMm - arch.top }) ? 'over-cutout' : null;
}

export function boundsOf(boxes: Box[]): Box | null {
	if (boxes.length === 0) return null;
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	return { x: left, y: top, w: Math.max(...boxes.map((box) => box.x + box.w)) - left, h: Math.max(...boxes.map((box) => box.y + box.h)) - top };
}

const edgesOf = (box: Box, axis: 'x' | 'y'): number[] => (axis === 'x' ? [box.x, box.x + box.w / 2, box.x + box.w] : [box.y, box.y + box.h / 2, box.y + box.h]);

interface SnapLine {
	value: number;
	from: number;
	to: number;
}

function snapLines(boxes: Box[], axis: 'x' | 'y'): SnapLine[] {
	return boxes.flatMap((box) => {
		const [from, to] = axis === 'x' ? [box.y, box.y + box.h] : [box.x, box.x + box.w];
		return edgesOf(box, axis).map((value) => ({ value, from, to }));
	});
}

function nearestSnap(box: Box, lines: SnapLine[], axis: 'x' | 'y', tolerance: number) {
	const edges = edgesOf(box, axis);
	let delta: number | null = null;
	for (const edge of edges) {
		for (const line of lines) {
			const distance = line.value - edge;
			if (Math.abs(distance) <= tolerance && (delta === null || Math.abs(distance) < Math.abs(delta))) delta = distance;
		}
	}
	if (delta === null) return null;
	const matches: { at: number; line: SnapLine }[] = [];
	for (const edge of edges) {
		for (const line of lines) {
			if (Math.abs(line.value - (edge + delta)) < 0.01) matches.push({ at: line.value, line });
		}
	}
	return { delta, matches };
}

export interface SnapGuide {
	axis: 'x' | 'y';
	at: number;
	from: number;
	to: number;
}

/** Pulls a box onto the edges and centres of others, or else onto the grid, and says what lined up. */
export function snapBox(box: Box, others: Box[], tolerance: number, grid: number): { dx: number; dy: number; guides: SnapGuide[] } {
	const snaps = { x: nearestSnap(box, snapLines(others, 'x'), 'x', tolerance), y: nearestSnap(box, snapLines(others, 'y'), 'y', tolerance) };
	const toGrid = (value: number) => (grid && grid > 0 ? Math.round(value / grid) * grid - value : 0);
	const dx = snaps.x ? snaps.x.delta : toGrid(box.x);
	const dy = snaps.y ? snaps.y.delta : toGrid(box.y);
	const moved = { ...box, x: box.x + dx, y: box.y + dy };
	const guides: SnapGuide[] = [];
	for (const axis of ['x', 'y'] as const) {
		const snap = snaps[axis];
		if (!snap) continue;
		const [start, end] = axis === 'x' ? [moved.y, moved.y + moved.h] : [moved.x, moved.x + moved.w];
		for (const { at, line } of snap.matches) {
			const from = Math.min(start, line.from);
			const to = Math.max(end, line.to);
			const existing = guides.find((guide) => guide.axis === axis && Math.abs(guide.at - at) < 0.01);
			if (existing) {
				existing.from = Math.min(existing.from, from);
				existing.to = Math.max(existing.to, to);
			} else {
				guides.push({ axis, at, from, to });
			}
		}
	}
	return { dx, dy, guides };
}

export interface GapMeasure {
	side: 'left' | 'right' | 'top' | 'bottom';
	distance: number;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	toEdge: boolean;
}

const facing = (a: Box, b: Box, axis: 'x' | 'y'): boolean => (axis === 'x' ? a.y < b.y + b.h && a.y + a.h > b.y : a.x < b.x + b.w && a.x + a.w > b.x);

/** The distance from a box to what's next to it on each side, or to the frame. */
export function measureGaps(box: Box, others: Box[], frame: Box): GapMeasure[] {
	const results: GapMeasure[] = [];
	const middleY = box.y + box.h / 2;
	const middleX = box.x + box.w / 2;
	for (const side of ['left', 'right', 'top', 'bottom'] as const) {
		let best: { distance: number; edge: boolean; at: number } | null = null;
		const consider = (distance: number, edge: boolean, at: number) => {
			if (distance < -0.01) return;
			if (!best || distance < best.distance) best = { distance, edge, at };
		};
		for (const other of others) {
			if (!facing(box, other, side === 'left' || side === 'right' ? 'x' : 'y')) continue;
			if (side === 'left') consider(box.x - (other.x + other.w), false, other.x + other.w);
			if (side === 'right') consider(other.x - (box.x + box.w), false, other.x);
			if (side === 'top') consider(box.y - (other.y + other.h), false, other.y + other.h);
			if (side === 'bottom') consider(other.y - (box.y + box.h), false, other.y);
		}
		if (side === 'left') consider(box.x - frame.x, true, frame.x);
		if (side === 'right') consider(frame.x + frame.w - (box.x + box.w), true, frame.x + frame.w);
		if (side === 'top') consider(box.y - frame.y, true, frame.y);
		if (side === 'bottom') consider(frame.y + frame.h - (box.y + box.h), true, frame.y + frame.h);
		const found = best as { distance: number; edge: boolean; at: number } | null;
		if (!found) continue;
		const base = { side, distance: found.distance, toEdge: found.edge };
		if (side === 'left') results.push({ ...base, x1: found.at, y1: middleY, x2: box.x, y2: middleY });
		if (side === 'right') results.push({ ...base, x1: box.x + box.w, y1: middleY, x2: found.at, y2: middleY });
		if (side === 'top') results.push({ ...base, x1: middleX, y1: found.at, x2: middleX, y2: box.y });
		if (side === 'bottom') results.push({ ...base, x1: middleX, y1: box.y + box.h, x2: middleX, y2: found.at });
	}
	return results;
}

const roundUp = (value: number, step: number): number => Math.ceil(value / step - 1e-9) * step;

/** The first spot on a board with room for a part, top row first. */
export function firstFreeSpot(
	width: number,
	height: number,
	placed: Box[],
	shape: BoardShape,
	dimensions: BoardDimensions,
	options: { gap?: number; margin?: number; step?: number } = {}
): { x: number; y: number } | null {
	const gap = options.gap ?? 10;
	const margin = options.margin ?? 20;
	const step = options.step ?? 5;
	const maxX = dimensions.widthMm - margin - width;
	const maxY = dimensions.heightMm - margin - height;
	if (maxX < margin - 0.01 || maxY < margin - 0.01) return null;
	const outline = outlineOf(shape, dimensions);
	const polygon = outline ? insetCorners(outline) : null;
	const xs = new Set([margin]);
	const ys = new Set([margin]);
	for (const box of placed) {
		xs.add(roundUp(box.x + box.w + gap, step));
		ys.add(roundUp(box.y + box.h + gap, step));
	}
	const arch = archCutout(shape, dimensions);
	if (arch) xs.add(roundUp(arch.x1 + gap, step));
	if (polygon) {
		for (const point of polygon) {
			xs.add(roundUp(point.x + margin, step));
			ys.add(roundUp(point.y + margin, step));
		}
	}
	const ascending = (a: number, b: number) => a - b;
	const candidatesX = [...xs].filter((value) => value <= maxX + 0.01).sort(ascending);
	const candidatesY = [...ys].filter((value) => value <= maxY + 0.01).sort(ascending);
	for (const y of candidatesY) {
		for (const x of candidatesX) {
			const fits = polygon
				? boxInsidePolygon({ x: x - margin, y: y - margin, w: width + margin * 2, h: height + margin * 2 }, polygon)
				: !fitProblem({ x, y, w: width, h: height }, shape, dimensions);
			if (!fits) continue;
			const clearance = { x: x - gap, y: y - gap, w: width + gap * 2, h: height + gap * 2 };
			if (!placed.some((box) => boxesOverlap(clearance, box))) return { x, y };
		}
	}
	return null;
}

function outlineCrosses(points: OutlinePoint[]): boolean {
	const count = points.length;
	const side = (a: OutlinePoint, b: OutlinePoint, c: OutlinePoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
	for (let i = 0; i < count; i++) {
		const a = points[i] as OutlinePoint;
		const b = points[(i + 1) % count] as OutlinePoint;
		for (let j = i + 1; j < count; j++) {
			if (j === i || (j + 1) % count === i || (i + 1) % count === j) continue;
			const c = points[j] as OutlinePoint;
			const d = points[(j + 1) % count] as OutlinePoint;
			const ab1 = side(c, d, a);
			const ab2 = side(c, d, b);
			const cd1 = side(a, b, c);
			const cd2 = side(a, b, d);
			if (((ab1 > 0 && ab2 < 0) || (ab1 < 0 && ab2 > 0)) && ((cd1 > 0 && cd2 < 0) || (cd1 < 0 && cd2 > 0))) return true;
		}
	}
	return false;
}

export type OutlineProblem = 'too-few' | 'crossing' | 'too-small';

export function outlineProblem(points: OutlinePoint[]): OutlineProblem | null {
	if (points.length < 3) return 'too-few';
	if (outlineCrosses(points)) return 'crossing';
	return Math.abs(signedArea(points)) < MIN_OUTLINE_AREA ? 'too-small' : null;
}

/** Removes repeated corners and moves an outline to start at its own top left. */
export function tidyOutline(points: OutlinePoint[]) {
	const round = (value: number) => Math.round(value * 10) / 10;
	const kept: OutlinePoint[] = [];
	for (const point of points) {
		const last = kept[kept.length - 1];
		if (!(last && Math.hypot(last.x - point.x, last.y - point.y) < 0.5)) kept.push(point);
	}
	while (kept.length > 1) {
		const first = kept[0] as OutlinePoint;
		const last = kept[kept.length - 1] as OutlinePoint;
		if (Math.hypot(first.x - last.x, first.y - last.y) >= 0.5) break;
		kept.pop();
	}
	const xs = kept.map((point) => point.x);
	const ys = kept.map((point) => point.y);
	const left = Math.min(...xs);
	const top = Math.min(...ys);
	return {
		points: kept.map((point) => ({ x: round(point.x - left), y: round(point.y - top), ...(point.r ? { r: point.r } : {}) })),
		dx: left,
		dy: top,
		w: round(Math.max(...xs) - left),
		h: round(Math.max(...ys) - top)
	};
}

/** The corners any board shape has, as a starting point for editing it by hand. */
export function shapeCorners(shape: BoardShape, dimensions: BoardDimensions): OutlinePoint[] {
	const outline = outlineOf(shape, dimensions);
	if (outline) return outline.map((point) => ({ ...point }));
	const { widthMm: width, heightMm: height } = dimensions;
	const corner = Math.min(BOARD_CORNER_MM, width / 4, height / 4);
	const arch = archCutout(shape, dimensions);
	if (!arch) {
		return [
			{ x: 0, y: 0, r: corner },
			{ x: width, y: 0, r: corner },
			{ x: width, y: height, r: corner },
			{ x: 0, y: height, r: corner }
		];
	}
	const { x0, x1, top, radius, openLeft, openRight } = arch;
	const points: OutlinePoint[] = [
		{ x: 0, y: 0, r: corner },
		{ x: width, y: 0, r: corner }
	];
	if (openRight) points.push({ x: width, y: top });
	else points.push({ x: width, y: height, r: corner }, { x: x1, y: height }, { x: x1, y: top, r: radius });
	if (openLeft) points.push({ x: 0, y: top });
	else points.push({ x: x0, y: top, r: radius }, { x: x0, y: height }, { x: 0, y: height, r: corner });
	return points;
}

function spansAt(points: OutlinePoint[], direction: 'h' | 'v', at: number): [number, number][] {
	const crossings: number[] = [];
	points.forEach((point, index) => {
		const next = points[(index + 1) % points.length] as OutlinePoint;
		const [a, b, c, d] = direction === 'h' ? [point.y, next.y, point.x, next.x] : [point.x, next.x, point.y, next.y];
		if (a > at !== b > at) crossings.push(c + ((at - a) * (d - c)) / (b - a));
	});
	crossings.sort((a, b) => a - b);
	const spans: [number, number][] = [];
	for (let index = 0; index + 1 < crossings.length; index += 2) spans.push([crossings[index] as number, crossings[index + 1] as number]);
	return spans;
}

/** Where a strip running through a shape stays inside it along both of its long edges. */
export function stripSpans(points: OutlinePoint[], direction: 'h' | 'v', near: number, far: number): [number, number][] {
	const spans: [number, number][] = [];
	for (const [a0, a1] of spansAt(points, direction, near)) {
		for (const [b0, b1] of spansAt(points, direction, far)) {
			const start = Math.max(a0, b0);
			const end = Math.min(a1, b1);
			if (end > start) spans.push([start, end]);
		}
	}
	return spans.sort((a, b) => a[0] - b[0]);
}

export function scaleOutline(outline: OutlinePoint[], scaleX: number, scaleY: number): OutlinePoint[] {
	const round = (value: number) => Math.round(value * 10) / 10;
	return outline.map((point) => ({ ...point, x: round(point.x * scaleX), y: round(point.y * scaleY) }));
}
