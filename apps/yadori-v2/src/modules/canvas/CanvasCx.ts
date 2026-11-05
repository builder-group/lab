import { createState } from 'feature-state';

/** Screen pixels per millimetre, and where the canvas origin sits on screen */
export interface TCamera {
	x: number;
	y: number;
	zoom: number;
}

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 20;

/** Camera state. It lives outside the document, so it never enters Undo. */
export class CanvasCx {
	readonly $camera = createState<TCamera>({ x: 40, y: 40, zoom: 0.25 });

	panBy(dx: number, dy: number): void {
		const { x, y, zoom } = this.$camera.value;
		this.$camera.set({ x: x + dx, y: y + dy, zoom });
	}

	/** Keeps the canvas point under `screenX`, `screenY` where it is */
	zoomAt(screenX: number, screenY: number, factor: number): void {
		const { x, y, zoom } = this.$camera.value;
		const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
		const scale = nextZoom / zoom;
		this.$camera.set({ x: screenX - (screenX - x) * scale, y: screenY - (screenY - y) * scale, zoom: nextZoom });
	}
}

export function cameraTransform(camera: TCamera): string {
	return `translate(${camera.x} ${camera.y}) scale(${camera.zoom})`;
}
