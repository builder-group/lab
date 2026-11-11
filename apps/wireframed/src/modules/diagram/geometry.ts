import type { DiagramNode, LabelPosition, Point, Rect } from './types';

export interface NodeTransform {
	rotation: number;
	flipHorizontal: boolean;
	flipVertical: boolean;
}

export function nodeTransform(node: DiagramNode): NodeTransform {
	const rotation = node.data['rotation'];
	return {
		rotation: typeof rotation === 'number' ? ((rotation % 360) + 360) % 360 : 0,
		flipHorizontal: node.data['flipHorizontal'] === true,
		flipVertical: node.data['flipVertical'] === true
	};
}

/** The SVG transform for a node's body, or undefined when it isn't turned. Parts turn about their centre. */
export function nodeBodyTransform(node: DiagramNode): string | undefined {
	const { rotation, flipHorizontal, flipVertical } = nodeTransform(node);
	if (rotation === 0 && !flipHorizontal && !flipVertical) return undefined;
	const centerX = node.x + node.width / 2;
	const centerY = node.y + node.height / 2;
	const turn = rotation ? ` rotate(${rotation})` : '';
	const flip = flipHorizontal || flipVertical ? ` scale(${flipHorizontal ? -1 : 1} ${flipVertical ? -1 : 1})` : '';
	return `translate(${centerX} ${centerY})${turn}${flip} translate(${-centerX} ${-centerY})`;
}

/** A spot along a wire's longest straight run, varied so wires in the same channel don't stack labels. */
export function wireLabelPosition(points: Point[], wireIndex: number): Point | null {
	let start: Point | null = null;
	let end: Point | null = null;
	let longest = -1;
	for (let index = 0; index + 1 < points.length; index++) {
		const a = points[index] as Point;
		const b = points[index + 1] as Point;
		const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
		if (length > longest) {
			longest = length;
			start = a;
			end = b;
		}
	}
	if (!start || !end) return null;
	const along = 0.3 + (wireIndex % 3) * 0.2;
	return { x: start.x + (end.x - start.x) * along, y: start.y + (end.y - start.y) * along };
}

/** The box a node takes up on the canvas once it's turned. */
export function nodeBounds(node: DiagramNode): Rect {
	if (node.type === 'line' && typeof node.data['lineEndX'] === 'number') {
		const endX = node.x + node.data['lineEndX'];
		const endY = node.y + Number(node.data['lineEndY'] ?? 0);
		return {
			x: Math.min(node.x, endX),
			y: Math.min(node.y, endY),
			width: Math.abs(endX - node.x),
			height: Math.abs(endY - node.y)
		};
	}
	const { rotation } = nodeTransform(node);
	const radians = (rotation * Math.PI) / 180;
	const width = Math.abs(node.width * Math.cos(radians)) + Math.abs(node.height * Math.sin(radians));
	const height = Math.abs(node.width * Math.sin(radians)) + Math.abs(node.height * Math.cos(radians));
	const center: Point = { x: node.x + node.width / 2, y: node.y + node.height / 2 };
	return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

export const MIN_NODE_SIZE = 20;
const MAX_NODE_SIZE = 24000;

export const clampNodeSize = (size: number): number => Math.max(MIN_NODE_SIZE, Math.min(MAX_NODE_SIZE, Math.round(size)));

export function rectsOverlap(a: Rect, b: Rect): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function rectFromPoints(a: Point, b: Point): Rect {
	return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

function rotateAround(point: Point, center: Point, degrees: number): Point {
	const radians = (degrees * Math.PI) / 180;
	const cos = Math.cos(radians);
	const sin = Math.sin(radians);
	const dx = point.x - center.x;
	const dy = point.y - center.y;
	return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}

const nodeCenter = (node: DiagramNode): Point => ({ x: node.x + node.width / 2, y: node.y + node.height / 2 });

// Rotation ---------------------------------------------------------------------

const ROTATE_HANDLE_GAP = 18;
const ROTATION_NOTCH = 5;

/** Where the rotate handle sits: just beyond the node's top-right corner, turning with it. */
export function rotateHandlePoint(node: DiagramNode): Point {
	const corner = {
		x: node.x + node.width + ROTATE_HANDLE_GAP,
		y: node.y - ROTATE_HANDLE_GAP
	};
	return rotateAround(corner, nodeCenter(node), nodeTransform(node).rotation);
}

/** The pointer's bearing from the node's centre, with 0 pointing up. */
export function pointerAngle(node: DiagramNode, pointer: Point): number {
	const center = nodeCenter(node);
	return (Math.atan2(pointer.y - center.y, pointer.x - center.x) * 180) / Math.PI + 90;
}

/** Holding shift steps by 15 degrees. Otherwise rotation is free, with a notch at each 45. */
export function snapRotation(degrees: number, fine: boolean): number {
	let turned = (degrees || 0) % 360;
	if (turned < 0) turned += 360;
	if (fine) return (Math.round(turned / 15) * 15) % 360;
	const nearest = Math.round(turned / 45) * 45;
	return Math.abs(turned - nearest) <= ROTATION_NOTCH ? nearest % 360 : turned;
}

export function rotationAtPointer(
	node: DiagramNode,
	pointer: Point,
	startAngle: number,
	startRotation: number,
	fine: boolean
): number {
	return snapRotation(startRotation + (pointerAngle(node, pointer) - startAngle), fine);
}

// Resizing ---------------------------------------------------------------------

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'se' | 'sw';

export const RESIZE_CURSORS: Record<ResizeHandle, string> = {
	n: 'ns-resize',
	s: 'ns-resize',
	e: 'ew-resize',
	w: 'ew-resize',
	nw: 'nwse-resize',
	se: 'nwse-resize',
	ne: 'nesw-resize',
	sw: 'nesw-resize'
};

export function resizeHandlePoints(node: DiagramNode): (Point & { handle: ResizeHandle })[] {
	const center = nodeCenter(node);
	const { rotation } = nodeTransform(node);
	const corners: [ResizeHandle, number, number][] = [
		['nw', node.x, node.y],
		['ne', node.x + node.width, node.y],
		['se', node.x + node.width, node.y + node.height],
		['sw', node.x, node.y + node.height]
	];
	return corners.map(([handle, x, y]) => ({ handle, ...rotateAround({ x, y }, center, rotation) }));
}

/** Everything drawn from artwork keeps its proportions, unless told otherwise. */
export function nodeAspect(node: DiagramNode): number | null {
	if (node.data.freeAspect) return null;
	if (typeof node.data.shapeAspect === 'number' && node.data.shapeAspect > 0) return node.data.shapeAspect;
	if (node.shape || typeof node.data['imageData'] === 'string') return node.width / Math.max(node.height, 1);
	return null;
}

const RESIZABLE_TYPES = new Set(['area', 'text', 'rect', 'circle', 'triangle', 'image']);

export function canResize(node: DiagramNode): boolean {
	return !node.data.locked && (RESIZABLE_TYPES.has(node.type) || (node.type !== 'line' && !!node.componentId));
}

export const canRotate = (node: DiagramNode): boolean => node.type !== 'line' && !node.data.locked;

/** The box a drag on a resize handle gives. The delta is in screen axes; the box turns with the node. */
export function resizeBox(start: Rect, handle: ResizeHandle, rotation: number, delta: Point, aspect: number | null): Rect {
	const local = rotation ? rotateAround(delta, { x: 0, y: 0 }, -rotation) : delta;
	let { x, y, width, height } = start;
	if (handle.includes('e')) width = Math.max(MIN_NODE_SIZE, start.width + local.x);
	if (handle.includes('w')) {
		width = Math.max(MIN_NODE_SIZE, start.width - local.x);
		x = start.x + (start.width - width);
	}
	if (handle.includes('s')) height = Math.max(MIN_NODE_SIZE, start.height + local.y);
	if (handle.includes('n')) {
		height = Math.max(MIN_NODE_SIZE, start.height - local.y);
		y = start.y + (start.height - height);
	}
	if (!aspect || aspect <= 0) return { x, y, width, height };
	const widthLeads =
		handle === 'e' || handle === 'w'
			? true
			: handle === 'n' || handle === 's'
				? false
				: Math.abs(width / start.width - 1) >= Math.abs(height / start.height - 1);
	const finalWidth = widthLeads ? width : Math.max(MIN_NODE_SIZE, height * aspect);
	const finalHeight = widthLeads ? Math.max(MIN_NODE_SIZE, width / aspect) : height;
	return {
		width: finalWidth,
		height: finalHeight,
		x: handle.includes('w') ? start.x + (start.width - finalWidth) : x,
		y: handle.includes('n') ? start.y + (start.height - finalHeight) : y
	};
}

const SHAPE_TYPES = new Set(['rect', 'circle', 'triangle', 'area']);
export const SHAPE_EDGE_BAND = 6;

/** Plain shapes can be resized from any edge, selected or not. Null means the point isn't on an edge. */
export function shapeEdgeAt(node: DiagramNode, point: Point, band = SHAPE_EDGE_BAND): ResizeHandle | null {
	if (!SHAPE_TYPES.has(node.type) || node.data.locked) return null;
	const right = node.x + node.width;
	const bottom = node.y + node.height;
	if (point.x < node.x - band || point.x > right + band || point.y < node.y - band || point.y > bottom + band) return null;
	const vertical = Math.abs(point.y - node.y) <= band ? 'n' : Math.abs(point.y - bottom) <= band ? 's' : '';
	const horizontal = Math.abs(point.x - node.x) <= band ? 'w' : Math.abs(point.x - right) <= band ? 'e' : '';
	return (`${vertical}${horizontal}` || null) as ResizeHandle | null;
}

// Snapping to other components ---------------------------------------------------

const ALIGN_MARGIN = 2;
export const ALIGN_SNAP_DISTANCE = 8;

export interface AlignmentRefs {
	xRefs: number[];
	yRefs: number[];
}

export interface AlignmentGuide {
	axis: 'x' | 'y';
	position: number;
}

function alignmentBox(node: DiagramNode): Rect {
	const box = nodeBounds(node);
	return {
		x: box.x - ALIGN_MARGIN,
		y: box.y - ALIGN_MARGIN,
		width: box.width + ALIGN_MARGIN * 2,
		height: box.height + ALIGN_MARGIN * 2
	};
}

export function alignmentRefs(nodes: DiagramNode[], movingIds: Iterable<string>): AlignmentRefs {
	const moving = new Set(movingIds);
	const xRefs: number[] = [];
	const yRefs: number[] = [];
	for (const node of nodes) {
		if (moving.has(node.id)) continue;
		const box = alignmentBox(node);
		xRefs.push(box.x, box.x + box.width, box.x + box.width / 2);
		yRefs.push(box.y, box.y + box.height, box.y + box.height / 2);
	}
	return { xRefs, yRefs };
}

function closestRef(values: number[], refs: number[]): { position: number; shift: number } | null {
	let best: { position: number; shift: number } | null = null;
	let distance = ALIGN_SNAP_DISTANCE;
	for (const value of values) {
		for (const ref of refs) {
			const gap = Math.abs(value - ref);
			if (gap < distance || (gap === distance && !best)) {
				distance = gap;
				best = { position: ref, shift: ref - value };
			}
		}
	}
	return best;
}

/**
 * Lines a dragged selection up with the components around it, judged by one lead node.
 * Guides show whenever edges line up; the selection only shifts onto them when `snap` is on.
 */
export function alignPositions(
	positions: Map<string, Point>,
	lead: DiagramNode,
	refs: AlignmentRefs,
	snap: boolean
): { positions: Map<string, Point>; guides: AlignmentGuide[] } {
	const at = positions.get(lead.id) ?? lead;
	const box = alignmentBox({ ...lead, x: at.x, y: at.y });
	const onX = closestRef([box.x, box.x + box.width / 2, box.x + box.width], refs.xRefs);
	const onY = closestRef([box.y, box.y + box.height / 2, box.y + box.height], refs.yRefs);
	const guides: AlignmentGuide[] = [
		...(onX ? [{ axis: 'x' as const, position: onX.position }] : []),
		...(onY ? [{ axis: 'y' as const, position: onY.position }] : [])
	];
	const shiftX = onX?.shift ?? 0;
	const shiftY = onY?.shift ?? 0;
	if (!snap || (shiftX === 0 && shiftY === 0)) return { positions, guides };
	const shifted = new Map<string, Point>();
	for (const [id, point] of positions) shifted.set(id, { x: point.x + shiftX, y: point.y + shiftY });
	return { positions: shifted, guides };
}

// Labels and ports ----------------------------------------------------------------

const LABEL_GAP = 16;
const LABEL_DRAG_LIMIT = 80;
const LABEL_ANCHOR_REACH = 48;

/** Offsets from the node's centre for each named label position. */
export function labelAnchors(node: DiagramNode): Record<LabelPosition, Point> {
	const box = nodeBounds(node);
	return {
		top: { x: 0, y: -box.height / 2 - LABEL_GAP / 2 },
		bottom: { x: 0, y: box.height / 2 + LABEL_GAP },
		left: { x: -box.width / 2 - LABEL_GAP * 2, y: 0 },
		right: { x: box.width / 2 + LABEL_GAP * 2, y: 0 },
		center: { x: 0, y: 0 }
	};
}

/** Where a node's name is drawn. */
export function nodeLabelPoint(node: DiagramNode): Point {
	const center = nodeCenter(node);
	const { labelOffset, labelPositionOverride } = node.data;
	const anchor = labelOffset ?? labelAnchors(node)[labelPositionOverride ?? 'bottom'];
	return { x: center.x + anchor.x, y: center.y + anchor.y };
}

export type LabelPlacement = { labelOffset: Point } | { labelPositionOverride: LabelPosition };

/** An alt-drag of a label: it clings to the named positions, and sits anywhere else near the node. */
export function dragLabelPlacement(node: DiagramNode, pointer: Point, zoom: number): LabelPlacement {
	const center = nodeCenter(node);
	const box = nodeBounds(node);
	const limitX = box.width / 2 + LABEL_DRAG_LIMIT;
	const limitY = box.height / 2 + LABEL_DRAG_LIMIT;
	const offset = {
		x: Math.max(-limitX, Math.min(limitX, pointer.x - center.x)),
		y: Math.max(-limitY, Math.min(limitY, pointer.y - center.y))
	};
	let closest: LabelPosition | null = null;
	let reach = LABEL_ANCHOR_REACH / Math.max(zoom, 0.0001);
	const anchors = labelAnchors(node);
	for (const position of ['top', 'bottom', 'left', 'right', 'center'] as const) {
		const distance = Math.hypot(offset.x - anchors[position].x, offset.y - anchors[position].y);
		if (distance < reach) {
			reach = distance;
			closest = position;
		}
	}
	return closest ? { labelPositionOverride: closest } : { labelOffset: offset };
}

/** The side and offset of the node's outline closest to a pointer, for an alt-drag of a port. */
export function portPlacementAt(node: DiagramNode, pointer: Point): { side: 'top' | 'right' | 'bottom' | 'left'; offset: number } {
	const { rotation, flipHorizontal, flipVertical } = nodeTransform(node);
	const center = nodeCenter(node);
	const local = rotateAround(pointer, center, -rotation);
	const x = flipHorizontal ? center.x * 2 - local.x : local.x;
	const y = flipVertical ? center.y * 2 - local.y : local.y;
	const distances = {
		left: Math.abs(x - node.x),
		right: Math.abs(x - (node.x + node.width)),
		top: Math.abs(y - node.y),
		bottom: Math.abs(y - (node.y + node.height))
	};
	const side = (Object.keys(distances) as (keyof typeof distances)[]).reduce((best, candidate) =>
		distances[candidate] < distances[best] ? candidate : best
	);
	const along =
		side === 'left' || side === 'right' ? (y - node.y) / Math.max(node.height, 1) : (x - node.x) / Math.max(node.width, 1);
	return { side, offset: Math.round(Math.max(0, Math.min(1, along)) * 100) / 100 };
}

/** Does a line segment touch a rectangle? */
export function segmentTouchesRect(a: Point, b: Point, rect: Rect): boolean {
	let enter = 0;
	let exit = 1;
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const clip = (direction: number, distance: number): boolean => {
		if (direction === 0) return distance >= 0;
		const ratio = distance / direction;
		if (direction < 0) {
			if (ratio > exit) return false;
			if (ratio > enter) enter = ratio;
		} else {
			if (ratio < enter) return false;
			if (ratio < exit) exit = ratio;
		}
		return true;
	};
	return (
		clip(-dx, a.x - rect.x) &&
		clip(dx, rect.x + rect.width - a.x) &&
		clip(-dy, a.y - rect.y) &&
		clip(dy, rect.y + rect.height - a.y)
	);
}

/** The nearest point on a path, and which of its segments that falls on. */
export function closestOnPath(path: Point[], at: Point): { point: Point; index: number; distance: number } | null {
	let best: { point: Point; index: number; distance: number } | null = null;
	path.forEach((start, index) => {
		const end = path[index + 1];
		if (!end) return;
		const spanX = end.x - start.x;
		const spanY = end.y - start.y;
		const length = spanX * spanX + spanY * spanY;
		const along = length === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - start.x) * spanX + (at.y - start.y) * spanY) / length));
		const point = { x: start.x + spanX * along, y: start.y + spanY * along };
		const distance = Math.hypot(at.x - point.x, at.y - point.y);
		if (!best || distance < best.distance) best = { point, index, distance };
	});
	return best;
}
