import { partLook, type TCore } from '@/environment/core';
import type { TBox, TPoint } from './camera';

/** The side of a part a port faces, which is the way a route leaves it */
export type TSide = 'top' | 'right' | 'bottom' | 'left';

const SIDES: TSide[] = ['top', 'right', 'bottom', 'left'];

/**
 * A dashed box is 120 units along its longest side. Zoomed in past true size it keeps 120 pixels, so it never passes as real
 * scale. Zoomed out it takes 120 millimetres and shrinks with everything else, so a project with many of them still fits on
 * screen. With a drawing it takes the drawing's proportions, and with none it is square.
 */
export const UNKNOWN_BOX_PIXELS = 120;
/** A flat drawing still gets a box that holds its name's worth of presence */
const UNKNOWN_BOX_SHORTEST = 64;
const UNKNOWN_BOX_INSET = 8;

/** A part's shape as drawn: true size in millimetres, or the dashed box in its own units */
export interface TPartShape {
	isTrueScale: boolean;
	width: number;
	height: number;
	/** Ports in the same units as the size, with the side they face before rotation */
	ports: TShapePort[];
	/** Where a dashed box's drawing sits inside it */
	inner?: TBox;
}

export interface TShapePort {
	port: TCore.Port;
	x: number;
	y: number;
	side: TSide;
}

const shapes = new WeakMap<TCore.PartDefinition, TPartShape>();

export function partShape(definition: TCore.PartDefinition): TPartShape {
	const cached = shapes.get(definition);
	if (cached != null) {
		return cached;
	}
	const look = partLook(definition);
	const width = definition.body?.width?.value;
	const height = definition.body?.height?.value;
	const shape: TPartShape =
		look.isTrueScale && width != null && height != null ? trueScaleShape(definition, width, height) : dashedShape(definition);
	shapes.set(definition, shape);
	return shape;
}

function trueScaleShape(definition: TCore.PartDefinition, width: number, height: number): TPartShape {
	return {
		isTrueScale: true,
		width,
		height,
		ports: (definition.ports ?? []).map((port) => ({ port, x: port.x, y: port.y, side: nearestSide(port.x, port.y, width, height) }))
	};
}

/** The drawing's own width and height, which its ports are measured in */
function drawingSize(definition: TCore.PartDefinition): { width: number; height: number } | null {
	const match = definition.artSvg != null ? /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(definition.artSvg) : null;
	const width = match != null ? Number(match[1]) : 0;
	const height = match != null ? Number(match[2]) : 0;
	return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * With a drawing, ports sit on what's drawn, as the pack measures them on it. The size still isn't real, so the dashed box
 * says so. With no drawing, port coordinates say only roughly where each port sits, so they keep their side and their order,
 * spaced evenly along the box's edge.
 */
function dashedShape(definition: TCore.PartDefinition): TPartShape {
	const drawing = drawingSize(definition);
	return drawing != null ? dashedShapeOfDrawing(definition, drawing) : dashedShapeOfPorts(definition);
}

function dashedShapeOfDrawing(definition: TCore.PartDefinition, drawing: { width: number; height: number }): TPartShape {
	const room = UNKNOWN_BOX_PIXELS - UNKNOWN_BOX_INSET * 2;
	const fit = room / Math.max(drawing.width, drawing.height);
	const innerWidth = drawing.width * fit;
	const innerHeight = drawing.height * fit;
	const width = Math.max(innerWidth + UNKNOWN_BOX_INSET * 2, UNKNOWN_BOX_SHORTEST);
	const height = Math.max(innerHeight + UNKNOWN_BOX_INSET * 2, UNKNOWN_BOX_SHORTEST);
	const inner = { x: (width - innerWidth) / 2, y: (height - innerHeight) / 2, width: innerWidth, height: innerHeight };
	const ports = (definition.ports ?? []).map((port) => {
		const x = inner.x + Math.max(0, Math.min(port.x, drawing.width)) * fit;
		const y = inner.y + Math.max(0, Math.min(port.y, drawing.height)) * fit;
		return { port, x, y, side: nearestSide(x, y, width, height) };
	});
	return { isTrueScale: false, width, height, ports, inner };
}

function dashedShapeOfPorts(definition: TCore.PartDefinition): TPartShape {
	const size = UNKNOWN_BOX_PIXELS;
	const ports = definition.ports ?? [];
	const xs = ports.map((port) => port.x);
	const ys = ports.map((port) => port.y);
	const spanX = Math.max(...xs, 1);
	const spanY = Math.max(...ys, 1);
	const bySide = new Map<TSide, TCore.Port[]>();
	for (const port of ports) {
		const side = ports.length === 1 ? 'right' : nearestSide(port.x, port.y, spanX, spanY);
		bySide.set(side, [...(bySide.get(side) ?? []), port]);
	}
	const shapePorts: TShapePort[] = [];
	for (const [side, onSide] of bySide) {
		const isVertical = side === 'left' || side === 'right';
		const ordered = [...onSide].sort((a, b) => (isVertical ? a.y - b.y : a.x - b.x));
		ordered.forEach((port, index) => {
			const along = (size * (index + 1)) / (ordered.length + 1);
			const x = side === 'left' ? 0 : side === 'right' ? size : along;
			const y = side === 'top' ? 0 : side === 'bottom' ? size : along;
			shapePorts.push({ port, x: isVertical ? x : along, y: isVertical ? along : y, side });
		});
	}
	const inset = UNKNOWN_BOX_INSET;
	return { isTrueScale: false, width: size, height: size, ports: shapePorts, inner: { x: inset, y: inset, width: size - inset * 2, height: size - inset * 2 } };
}

function nearestSide(x: number, y: number, width: number, height: number): TSide {
	const distances: [TSide, number][] = [
		['top', y],
		['right', width - x],
		['bottom', height - y],
		['left', x]
	];
	return distances.reduce((best, entry) => (entry[1] < best[1] ? entry : best))[0];
}

/** Millimetres per shape unit: 1 for a true-scale part, and for a dashed box too until zooming in past true size */
export function shapeScale(shape: TPartShape, zoom: number): number {
	return shape.isTrueScale ? 1 : 1 / Math.max(zoom, 1);
}

/** Where the placement sits, after its rotation, in millimetres. `x` and `y` are its top-left at every rotation. */
export function placementBox(placement: TCore.Placement, shape: TPartShape, zoom: number): TBox {
	const scale = shapeScale(shape, zoom);
	const isSideways = placement.rotation % 2 === 1;
	return {
		x: placement.x,
		y: placement.y,
		width: (isSideways ? shape.height : shape.width) * scale,
		height: (isSideways ? shape.width : shape.height) * scale
	};
}

/** A point in the part's own units to canvas millimetres */
export function placementPoint(placement: TCore.Placement, shape: TPartShape, zoom: number, local: TPoint): TPoint {
	const scale = shapeScale(shape, zoom);
	const rotated = rotatePoint(local, shape.width, shape.height, placement.rotation);
	return { x: placement.x + rotated.x * scale, y: placement.y + rotated.y * scale };
}

function rotatePoint(point: TPoint, width: number, height: number, rotation: number): TPoint {
	switch (rotation % 4) {
		case 1:
			return { x: height - point.y, y: point.x };
		case 2:
			return { x: width - point.x, y: height - point.y };
		case 3:
			return { x: point.y, y: width - point.x };
		default:
			return point;
	}
}

export function rotatedSide(side: TSide, rotation: number): TSide {
	return SIDES[(SIDES.indexOf(side) + rotation) % 4] as TSide;
}

export function sideOfPort(placement: TCore.Placement, shape: TPartShape, shapePort: TShapePort): TSide {
	return rotatedSide(shapePort.side, placement.rotation);
}

/** The SVG transform that draws a part's own units at its place on the canvas */
export function placementTransform(placement: TCore.Placement, shape: TPartShape, zoom: number): string {
	const scale = shapeScale(shape, zoom);
	const scaled = shape.isTrueScale ? '' : ` scale(${scale})`;
	switch (placement.rotation % 4) {
		case 1:
			return `translate(${placement.x + shape.height * scale} ${placement.y}) rotate(90)${scaled}`;
		case 2:
			return `translate(${placement.x + shape.width * scale} ${placement.y + shape.height * scale}) rotate(180)${scaled}`;
		case 3:
			return `translate(${placement.x} ${placement.y + shape.width * scale}) rotate(270)${scaled}`;
		default:
			return `translate(${placement.x} ${placement.y})${scaled}`;
	}
}
