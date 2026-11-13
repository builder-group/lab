import type { Point, Rect } from '@/modules/diagram/types';

// The region step's frame, in drawing units.

export type FrameHandle = 'n' | 'e' | 's' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const MIN_FRAME_SIDE = 40;

export interface View {
	x: number;
	y: number;
	zoom: number;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 4;
export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/**
 * A frame around a drawing that leaves room for a title block, so nothing starts out covered.
 * With no ratio, the frame is the drawing's own shape plus that room.
 */
export function defaultFrame(drawing: Rect, ratio: number | null, blockShare = 0, blockOnTop = false): Rect {
	const share = Math.min(blockShare, 0.6);
	if (ratio === null) {
		const height = drawing.height / (1 - share);
		return { x: drawing.x, y: blockOnTop ? drawing.y - (height - drawing.height) : drawing.y, width: drawing.width, height };
	}
	const height = Math.max(drawing.height / (1 - share), drawing.width / ratio);
	const width = height * ratio;
	const band = height * share;
	const room = height - band - drawing.height;
	return {
		x: drawing.x - (width - drawing.width) / 2,
		y: blockOnTop ? drawing.y - band - room / 2 : drawing.y - room / 2,
		width,
		height
	};
}

/** The same frame at a new ratio, about its centre, keeping everything it showed. */
export function reshapeFrame(frame: Rect, ratio: number): Rect {
	const middle = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
	const width = Math.max(frame.width, frame.height * ratio);
	const height = width / ratio;
	return { x: middle.x - width / 2, y: middle.y - height / 2, width, height };
}

/** Drags one handle of a frame. With a ratio, the far corner stays put and the shape holds. */
export function resizeFrame(frame: Rect, handle: FrameHandle, delta: Point, ratio: number | null): Rect {
	let left = frame.x;
	let top = frame.y;
	let right = frame.x + frame.width;
	let bottom = frame.y + frame.height;
	if (handle.includes('w')) left = Math.min(left + delta.x, right - MIN_FRAME_SIDE);
	if (handle.includes('e')) right = Math.max(right + delta.x, left + MIN_FRAME_SIDE);
	if (handle.includes('n')) top = Math.min(top + delta.y, bottom - MIN_FRAME_SIDE);
	if (handle.includes('s')) bottom = Math.max(bottom + delta.y, top + MIN_FRAME_SIDE);
	if (ratio === null) return { x: left, y: top, width: right - left, height: bottom - top };
	const dragged = { width: right - left, height: bottom - top };
	const width = Math.max(dragged.width, dragged.height * ratio);
	const height = width / ratio;
	return {
		x: handle.includes('w') ? right - width : left,
		y: handle.includes('n') ? bottom - height : top,
		width,
		height
	};
}

/** The view that shows a box in the middle of a viewport, with a margin. */
export function fitView(box: Rect, viewport: { width: number; height: number }, margin = 32): View {
	const zoom = clampZoom(
		Math.min(Math.max(viewport.width - margin * 2, 1) / box.width, Math.max(viewport.height - margin * 2, 1) / box.height)
	);
	return {
		zoom,
		x: (viewport.width - box.width * zoom) / 2 - box.x * zoom,
		y: (viewport.height - box.height * zoom) / 2 - box.y * zoom
	};
}

/** Zooms about a point on screen, so what's under it stays there. */
export function zoomAbout(view: View, factor: number, point: Point): View {
	const zoom = clampZoom(view.zoom * factor);
	const ratio = zoom / view.zoom;
	return { zoom, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio };
}
