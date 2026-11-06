/** Screen pixels per millimetre, and where the canvas origin sits on screen */
export interface TCamera {
	x: number;
	y: number;
	zoom: number;
}

export interface TPoint {
	x: number;
	y: number;
}

export interface TBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 20;

export function clampZoom(zoom: number): number {
	return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function screenToWorld(camera: TCamera, screen: TPoint): TPoint {
	return { x: (screen.x - camera.x) / camera.zoom, y: (screen.y - camera.y) / camera.zoom };
}

export function worldToScreen(camera: TCamera, world: TPoint): TPoint {
	return { x: world.x * camera.zoom + camera.x, y: world.y * camera.zoom + camera.y };
}

/** Keeps the canvas point under `screen` where it is */
export function zoomedAt(camera: TCamera, screen: TPoint, zoom: number): TCamera {
	const nextZoom = clampZoom(zoom);
	const scale = nextZoom / camera.zoom;
	return { x: screen.x - (screen.x - camera.x) * scale, y: screen.y - (screen.y - camera.y) * scale, zoom: nextZoom };
}

/** Frames `box` in a viewport, leaving `inset` around it, and never closer than `maxZoom` */
export function fitted(box: TBox, viewport: TBox, maxZoom = 2): TCamera {
	const width = Math.max(box.width, 1);
	const height = Math.max(box.height, 1);
	const zoom = clampZoom(Math.min(viewport.width / width, viewport.height / height, maxZoom));
	return {
		zoom,
		x: viewport.x + (viewport.width - width * zoom) / 2 - box.x * zoom,
		y: viewport.y + (viewport.height - height * zoom) / 2 - box.y * zoom
	};
}

export function unionBox(boxes: TBox[]): TBox | null {
	const first = boxes[0];
	if (first == null) {
		return null;
	}
	let left = first.x;
	let top = first.y;
	let right = first.x + first.width;
	let bottom = first.y + first.height;
	for (const box of boxes) {
		left = Math.min(left, box.x);
		top = Math.min(top, box.y);
		right = Math.max(right, box.x + box.width);
		bottom = Math.max(bottom, box.y + box.height);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}

export function boxContains(box: TBox, point: TPoint): boolean {
	return point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
}

export function boxesTouch(a: TBox, b: TBox): boolean {
	return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

export function boxInside(inner: TBox, outer: TBox): boolean {
	return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

/** A round number of millimetres that is at least `minPixels` wide on screen, from the 1, 2, 5 series */
export function niceStep(zoom: number, minPixels: number): number {
	const target = minPixels / zoom;
	const magnitude = 10 ** Math.floor(Math.log10(target));
	for (const factor of [1, 2, 5, 10]) {
		if (factor * magnitude >= target) {
			return factor * magnitude;
		}
	}
	return 10 * magnitude;
}
