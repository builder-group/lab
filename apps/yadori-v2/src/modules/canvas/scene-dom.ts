import type { TCore } from '@/environment/core';
import { niceStep, type TCamera, type TPoint } from './camera';
import { distanceOf } from './distance';
import { placementTransform } from './geometry';
import { noteScale } from './notes';
import { autoRoute, routePath, type TAnchor } from './routes';
import type { TScene, TSceneRun } from './scene';

/** How far the composited layer reaches past the viewport on each side, in pixels */
export const OVERSCAN = 800;

/** A label in the zoom-space layer: it keeps one size on screen, and hides when what it names is tiny */
export interface TLabelEntry {
	element: HTMLElement;
	x: number;
	y: number;
	/** The width of the thing it names, in millimetres. Below `minPixels` on screen the label hides. */
	worldWidth: number | null;
	minPixels: number;
	/** Shrinks with the canvas when zoomed out, like a note, instead of keeping one size */
	isShrinking?: boolean;
}

/**
 * The elements a camera change and a drag touch directly, so they never render React. Panning only moves three
 * transforms. Zooming also repositions what must stay one size. A drag updates only what moved until it ends.
 */
export class SceneDom {
	stage: HTMLElement | null = null;
	layers: HTMLElement | null = null;
	world: SVGGElement | null = null;
	overlay: SVGGElement | null = null;
	labels: HTMLElement | null = null;
	grid: HTMLElement | null = null;

	private readonly labelEntries = new Map<string, TLabelEntry>();
	private readonly elements = new Map<string, Element>();
	private lastZoom = -1;
	/** The camera the drawing is drawn at. The layer's transform makes up the rest. */
	private anchor: TCamera | null = null;
	private isPanHeavy = false;
	private isZoomHeavy = false;
	private isLayerPromoted = false;
	private viewport = { width: 0, height: 0 };

	registerLabel(key: string, entry: TLabelEntry | null): void {
		if (entry == null) {
			this.labelEntries.delete(key);
			return;
		}
		this.labelEntries.set(key, entry);
		this.placeLabel(entry, this.lastZoom > 0 ? this.lastZoom : 1);
	}

	moveLabel(key: string, x: number, y: number): void {
		const entry = this.labelEntries.get(key);
		if (entry != null) {
			entry.x = x;
			entry.y = y;
			this.placeLabel(entry, this.lastZoom);
		}
	}

	private placeLabel(entry: TLabelEntry, zoom: number): void {
		const { element, x, y, worldWidth, minPixels, isShrinking = false } = entry;
		const isHidden = worldWidth != null && worldWidth * zoom < minPixels;
		element.style.display = isHidden ? 'none' : '';
		if (!isHidden) {
			element.style.transform = `translate(${x * zoom}px, ${y * zoom}px)${isShrinking && zoom < 1 ? ` scale(${noteScale(zoom)})` : ''}`;
		}
		if (worldWidth != null && !isHidden) {
			element.style.maxWidth = `${Math.max(worldWidth * zoom, 72)}px`;
		}
	}

	/**
	 * Moves the drawing to `camera`. Normally the drawing is redrawn at the new transform and stays crisp. With a lot on
	 * screen, the whole drawing moves as one composited layer instead, which costs the compositor almost nothing, and it is
	 * redrawn when the camera rests or runs past what the layer covers. Returns the zoom the drawing is actually drawn at.
	 */
	applyCamera(camera: TCamera, isResting = false): number {
		this.applyGrid(camera);
		const anchor = this.anchor;
		const wantsLayer = anchor != null && !isResting && (camera.zoom !== anchor.zoom ? this.isZoomHeavy : this.isPanHeavy);
		if (wantsLayer && this.layerCovers(camera, anchor)) {
			this.setLayerPromoted(true);
			this.moveLayer(camera, anchor);
			return anchor.zoom;
		}
		this.setLayerPromoted(this.isPanHeavy);
		this.redraw(camera);
		return camera.zoom;
	}

	private layerCovers(camera: TCamera, anchor: TCamera): boolean {
		const scale = camera.zoom / anchor.zoom;
		if (scale < 0.4 || scale > 2.5) {
			return false;
		}
		const { width, height } = this.viewport;
		const left = camera.x - anchor.x * scale - OVERSCAN * scale;
		const top = camera.y - anchor.y * scale - OVERSCAN * scale;
		return left <= 0 && top <= 0 && left + (width + OVERSCAN * 2) * scale >= width && top + (height + OVERSCAN * 2) * scale >= height;
	}

	private moveLayer(camera: TCamera, anchor: TCamera): void {
		if (this.layers == null) {
			return;
		}
		const scale = camera.zoom / anchor.zoom;
		const pixelRatio = window.devicePixelRatio || 1;
		const x = Math.round((camera.x - anchor.x * scale) * pixelRatio) / pixelRatio;
		const y = Math.round((camera.y - anchor.y * scale) * pixelRatio) / pixelRatio;
		this.layers.style.transform = scale === 1 ? `translate(${x}px, ${y}px)` : `translate(${x}px, ${y}px) scale(${scale})`;
	}

	private redraw(camera: TCamera): void {
		const pixelRatio = window.devicePixelRatio || 1;
		// Whole device pixels, so hairlines and labels stay crisp
		const x = Math.round(camera.x * pixelRatio) / pixelRatio;
		const y = Math.round(camera.y * pixelRatio) / pixelRatio;
		const { zoom } = camera;
		this.anchor = { x, y, zoom };

		if (this.layers != null) {
			this.layers.style.transform = 'none';
		}
		const insideX = x + OVERSCAN;
		const insideY = y + OVERSCAN;
		this.world?.setAttribute('transform', `translate(${insideX} ${insideY}) scale(${zoom})`);
		this.overlay?.setAttribute('transform', `translate(${insideX} ${insideY})`);
		if (this.labels != null) {
			this.labels.style.transform = `translate(${insideX}px, ${insideY}px)`;
		}
		if (zoom !== this.lastZoom) {
			this.lastZoom = zoom;
			const scale = String(zoom);
			this.world?.style.setProperty('--z', scale);
			this.world?.setAttribute('data-distance', distanceOf(zoom));
			this.overlay?.setAttribute('data-distance', distanceOf(zoom));
			for (const entry of this.labelEntries.values()) {
				this.placeLabel(entry, zoom);
			}
		}
	}

	private applyGrid(camera: TCamera): void {
		if (this.grid != null) {
			const step = gridStep(camera.zoom) * camera.zoom;
			this.grid.style.backgroundSize = `${step}px ${step}px`;
			this.grid.style.backgroundPosition = `${camera.x - step / 2}px ${camera.y - step / 2}px`;
		}
	}

	setViewport(width: number, height: number): void {
		this.viewport = { width, height };
		if (this.layers != null) {
			this.layers.style.width = `${width + OVERSCAN * 2}px`;
			this.layers.style.height = `${height + OVERSCAN * 2}px`;
		}
	}

	/**
	 * Panning costs what's on screen, so it moves the layer only with a lot in view. Zooming restyles everything in the
	 * document, so there it's the total that counts.
	 */
	setHeaviness(isPanHeavy: boolean, isZoomHeavy: boolean): void {
		this.isPanHeavy = isPanHeavy;
		this.isZoomHeavy = isZoomHeavy;
	}

	private setLayerPromoted(isPromoted: boolean): void {
		if (isPromoted !== this.isLayerPromoted) {
			this.isLayerPromoted = isPromoted;
			if (this.layers != null) {
				this.layers.style.willChange = isPromoted ? 'transform' : 'auto';
			}
		}
	}

	// MARK: - Items

	placementElement(id: string): SVGGElement | null {
		return this.lookUp('placement', id) as SVGGElement | null;
	}

	runElement(id: string): SVGGElement | null {
		return this.lookUp('run', id) as SVGGElement | null;
	}

	frameElement(id: string): SVGRectElement | null {
		return this.lookUp('frame', id) as SVGRectElement | null;
	}

	/** A drag touches many elements every frame, so they come from an index. React may add or swap them, so a miss rebuilds it. */
	private lookUp(kind: string, id: string): Element | null {
		const key = `${kind}:${id}`;
		const known = this.elements.get(key);
		if (known?.isConnected === true) {
			return known;
		}
		const world = this.world;
		if (world == null) {
			return null;
		}
		this.elements.clear();
		for (const element of world.querySelectorAll('[data-placement],[data-run],[data-frame]')) {
			const { placement, run, frame } = (element as SVGElement).dataset;
			const name = placement != null ? `placement:${placement}` : run != null ? `run:${run}` : `frame:${frame ?? ''}`;
			this.elements.set(name, element);
		}
		return this.elements.get(key) ?? null;
	}

	setPlacement(id: string, placement: TCore.Placement, scene: TScene): void {
		const item = scene.placementById.get(id);
		if (item != null) {
			this.placementElement(id)?.setAttribute('transform', placementTransform(placement, item.shape, scene.zoom));
		}
	}

	/** The connection's own route draws in its lane. Any other, such as one being dragged, draws plainly. */
	setRoute(run: TSceneRun, route: TPoint[]): void {
		const element = this.runElement(run.id);
		if (element != null) {
			const path = routePath(route === run.route ? run.drawn : route);
			for (const child of element.children) {
				child.setAttribute('d', path);
			}
		}
	}

	/** A joint's dot and, when its ends stand apart, the line between them */
	setJoint(id: string, a: TAnchor, b: TAnchor): void {
		for (const element of this.world?.querySelectorAll(`[data-joint="${CSS.escape(id)}"]`) ?? []) {
			if (element.tagName === 'circle') {
				element.setAttribute('cx', String(a.x));
				element.setAttribute('cy', String(a.y));
			} else {
				element.setAttribute('d', routePath(autoRoute(a, b)));
			}
		}
	}

	setRoutePath(id: string, path: string): void {
		const element = this.runElement(id);
		if (element != null) {
			for (const child of element.children) {
				child.setAttribute('d', path);
			}
		}
	}

	setFrame(id: string, x: number, y: number, width: number, height: number): void {
		const element = this.frameElement(id);
		if (element != null) {
			element.setAttribute('x', String(x));
			element.setAttribute('y', String(y));
			element.setAttribute('width', String(width));
			element.setAttribute('height', String(height));
		}
	}

	setCursor(cursor: string): void {
		if (this.stage != null && this.stage.style.cursor !== cursor) {
			this.stage.style.cursor = cursor;
		}
	}
}

/** The dot grid's spacing: a round number of millimetres, never closer than 14 pixels */
export function gridStep(zoom: number): number {
	return Math.max(niceStep(zoom, 14), 1);
}
