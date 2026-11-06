import { partLook, type TCore } from '@/environment/core';
import type { TBox, TPoint } from './camera';

/** The side of a part a port faces, which is the way a route leaves it */
export type TSide = 'top' | 'right' | 'bottom' | 'left';

const SIDES: TSide[] = ['top', 'right', 'bottom', 'left'];

/**
 * A dashed box is 120 units across. Zoomed in past true size it keeps 120 pixels, so it never passes as real scale. Zoomed
 * out it takes 120 millimetres and shrinks with everything else, so a project with many of them still fits on screen.
 */
export const UNKNOWN_BOX_PIXELS = 120;

/** A part's shape as drawn: true size in millimetres, or the fixed dashed box in pixels */
export interface TPartShape {
	isTrueScale: boolean;
	width: number;
	height: number;
	/** Ports in the same units as the size, with the side they face before rotation */
	ports: TShapePort[];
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

/**
 * With no real size, port coordinates say only roughly where each port sits. They keep their side and their order, spaced
 * evenly along the box's edge.
 */
function dashedShape(definition: TCore.PartDefinition): TPartShape {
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
	return { isTrueScale: false, width: size, height: size, ports: shapePorts };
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
	const isSideways = shape.isTrueScale && placement.rotation % 2 === 1;
	return {
		x: placement.x,
		y: placement.y,
		width: (isSideways ? shape.height : shape.width) * scale,
		height: (isSideways ? shape.width : shape.height) * scale
	};
}

/** A point in the part's own units to canvas millimetres. A dashed box doesn't rotate: its layout is not real anyway. */
export function placementPoint(placement: TCore.Placement, shape: TPartShape, zoom: number, local: TPoint): TPoint {
	const scale = shapeScale(shape, zoom);
	const rotated = shape.isTrueScale ? rotatePoint(local, shape.width, shape.height, placement.rotation) : local;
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
	return shape.isTrueScale ? rotatedSide(shapePort.side, placement.rotation) : shapePort.side;
}

/** The SVG transform that draws a part's own units at its place on the canvas */
export function placementTransform(placement: TCore.Placement, shape: TPartShape, zoom: number): string {
	if (!shape.isTrueScale) {
		return `translate(${placement.x} ${placement.y}) scale(${shapeScale(shape, zoom)})`;
	}
	switch (placement.rotation % 4) {
		case 1:
			return `translate(${placement.x + shape.height} ${placement.y}) rotate(90)`;
		case 2:
			return `translate(${placement.x + shape.width} ${placement.y + shape.height}) rotate(180)`;
		case 3:
			return `translate(${placement.x} ${placement.y + shape.width}) rotate(270)`;
		default:
			return `translate(${placement.x} ${placement.y})`;
	}
}
