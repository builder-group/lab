import { drawnItems } from './drawing';
import { rasterPlan, type RasterFormat, type RasterLimits, type Tile } from './raster';
import { itemBounds, multiply, rectsOverlap, translation, scaling, type Matrix, type Scene, type SceneItem, type Stroke, type Subpath } from './scene';
import { MONO_FONT_STACK } from '@/modules/diagram/nodeText';
import { FONT_STACK } from './svg-writer';

// Paints a scene straight onto canvases, one tile at a time. An SVG drawn as a single image can't
// reach A0 at 300 DPI: browsers stop backing canvases long before 140 MP.

export class ExportCancelled extends Error {
	constructor() {
		super('Export cancelled');
		this.name = 'ExportCancelled';
	}
}

export interface RasterProgress {
	done: number;
	total: number;
}

export interface RenderedTile {
	blob: Blob;
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface RenderedRaster {
	tiles: RenderedTile[];
	width: number;
	height: number;
	clamped: boolean;
}

const DENSITY_RETRIES = [1, 0.6, 0.35];

type Images = Map<string, HTMLImageElement>;

async function loadImages(scene: Scene): Promise<Images> {
	const hrefs = new Set(scene.items.flatMap((item) => (item.kind === 'image' && item.href ? [item.href] : [])));
	const images: Images = new Map();
	await Promise.all(
		[...hrefs].map(async (href) => {
			const image = new Image();
			image.src = href;
			try {
				await image.decode();
				images.set(href, image);
			} catch {
				// A picture that won't decode leaves a gap, rather than stopping the export.
			}
		})
	);
	return images;
}

function trace(context: CanvasRenderingContext2D, subpaths: Subpath[]): void {
	context.beginPath();
	for (const { points, closed } of subpaths) {
		points.forEach((point, index) => {
			if (index === 0) context.moveTo(point.x, point.y);
			else context.lineTo(point.x, point.y);
		});
		if (closed) context.closePath();
	}
}

function applyStroke(context: CanvasRenderingContext2D, stroke: Stroke): void {
	context.strokeStyle = stroke.color;
	context.lineWidth = stroke.width;
	context.lineCap = stroke.cap ?? 'butt';
	context.lineJoin = stroke.join ?? 'miter';
	context.setLineDash(stroke.dash ?? []);
	context.stroke();
}

function paintImage(context: CanvasRenderingContext2D, item: Extract<SceneItem, { kind: 'image' }>, images: Images): void {
	const image = images.get(item.href);
	if (!image) return;
	if (item.fit === 'fill') {
		context.drawImage(image, item.x, item.y, item.width, item.height);
		return;
	}
	const natural = { width: image.naturalWidth || item.width, height: image.naturalHeight || item.height };
	const fit = Math.min(item.width / natural.width, item.height / natural.height);
	const width = natural.width * fit;
	const height = natural.height * fit;
	context.drawImage(image, item.x + (item.width - width) / 2, item.y + (item.height - height) / 2, width, height);
}

function paintGrid(
	context: CanvasRenderingContext2D,
	item: Extract<SceneItem, { kind: 'grid' }>,
	view: { left: number; top: number; right: number; bottom: number }
): void {
	context.fillStyle = item.color;
	const diameter = item.radius * 2;
	const firstColumn = Math.floor(view.left / item.spacing);
	const firstRow = Math.floor(view.top / item.spacing);
	for (let row = firstRow; row * item.spacing <= view.bottom; row++) {
		for (let column = firstColumn; column * item.spacing <= view.right; column++) {
			context.fillRect(column * item.spacing, row * item.spacing, diameter, diameter);
		}
	}
}

function paintItem(context: CanvasRenderingContext2D, item: SceneItem, base: Matrix, images: Images, view: { left: number; top: number; right: number; bottom: number }): void {
	context.save();
	try {
		context.setTransform(...(item.transform ? multiply(base, item.transform) : base));
		if (item.opacity !== undefined) context.globalAlpha = item.opacity;
		switch (item.kind) {
			case 'path':
				trace(context, item.subpaths);
				if (item.fill) {
					context.fillStyle = item.fill;
					context.fill();
				}
				if (item.stroke) applyStroke(context, item.stroke);
				break;
			case 'ellipse':
				context.beginPath();
				context.ellipse(item.cx, item.cy, item.rx, item.ry, 0, 0, Math.PI * 2);
				if (item.fill) {
					context.fillStyle = item.fill;
					context.fill();
				}
				if (item.stroke) applyStroke(context, item.stroke);
				break;
			case 'text':
				context.font = `${item.italic ? 'italic ' : ''}${item.weight ?? 400} ${item.size}px ${item.mono ? MONO_FONT_STACK : FONT_STACK}`;
				context.textAlign = item.anchor === 'middle' ? 'center' : item.anchor === 'end' ? 'right' : 'left';
				context.textBaseline = 'alphabetic';
				if (item.halo) {
					context.strokeStyle = item.halo.color;
					context.lineWidth = item.halo.width;
					context.lineJoin = 'round';
					context.strokeText(item.text, item.x, item.y);
				}
				context.fillStyle = item.color;
				context.fillText(item.text, item.x, item.y);
				if (item.underline) {
					const width = context.measureText(item.text).width;
					const left = item.anchor === 'middle' ? item.x - width / 2 : item.anchor === 'end' ? item.x - width : item.x;
					context.fillRect(left, item.y + item.size * 0.12, width, Math.max(item.size * 0.06, 0.5));
				}
				break;
			case 'image':
				paintImage(context, item, images);
				break;
			case 'grid':
				paintGrid(context, item, view);
				break;
		}
	} finally {
		context.restore();
	}
}

/** Paints the part of a scene one tile covers. Exported so a preview can paint at any scale. */
export function paintTile(context: CanvasRenderingContext2D, scene: Scene, scale: number, tile: Pick<Tile, 'x' | 'y' | 'w' | 'h'>, images: Images): void {
	const { bounds } = scene;
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.fillStyle = 'white';
	context.fillRect(0, 0, tile.w, tile.h);
	const base = multiply(translation(-tile.x, -tile.y), multiply(scaling(scale, scale), translation(-bounds.x, -bounds.y)));
	const slack = 1 / scale;
	const view = {
		left: bounds.x + tile.x / scale - slack,
		top: bounds.y + tile.y / scale - slack,
		right: bounds.x + (tile.x + tile.w) / scale + slack,
		bottom: bounds.y + (tile.y + tile.h) / scale + slack
	};
	const viewRect = { x: view.left, y: view.top, width: view.right - view.left, height: view.bottom - view.top };
	for (const item of drawnItems(scene)) {
		const box = itemBounds(item);
		if (box && !rectsOverlap(box, viewRect)) continue;
		paintItem(context, item, base, images, view);
	}
}

/** A browser can agree to a canvas it can't actually back, so check the far corner holds a pixel. */
function isBacked(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D): boolean {
	try {
		context.fillStyle = 'rgb(1,2,3)';
		context.fillRect(canvas.width - 1, canvas.height - 1, 1, 1);
		const pixel = context.getImageData(canvas.width - 1, canvas.height - 1, 1, 1).data;
		return pixel[0] === 1 && pixel[1] === 2 && pixel[2] === 3;
	} catch {
		return false;
	}
}

const encode = (canvas: HTMLCanvasElement): Promise<Blob | null> =>
	new Promise((resolve) => {
		try {
			canvas.toBlob(resolve, 'image/png');
		} catch {
			resolve(null);
		}
	});

const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export interface RasterOptions {
	format: RasterFormat;
	pageWidthMm?: number | null;
	targetLongPx?: number | null;
	limits?: RasterLimits;
	signal?: AbortSignal;
	onProgress?: (progress: RasterProgress) => void;
}

/** Paints every tile, stepping the density down if the browser can't allocate them. */
export async function renderRaster(scene: Scene, options: RasterOptions): Promise<RenderedRaster> {
	const { format, pageWidthMm, targetLongPx, limits, signal, onProgress } = options;
	onProgress?.({ done: 0, total: rasterPlan({ bounds: scene.bounds, format, ...(pageWidthMm ? { pageWidthMm } : {}), ...(targetLongPx ? { targetLongPx } : {}), ...(limits ? { limits } : {}) }).tiles.length });
	await document.fonts?.ready;
	const images = await loadImages(scene);
	let failure = 'The diagram could not be rendered for export.';
	for (const density of DENSITY_RETRIES) {
		const plan = rasterPlan({
			bounds: scene.bounds,
			format,
			density,
			...(pageWidthMm ? { pageWidthMm } : {}),
			...(targetLongPx ? { targetLongPx } : {}),
			...(limits ? { limits } : {})
		});
		const tiles: RenderedTile[] = [];
		let failed = false;
		for (const tile of plan.tiles) {
			if (signal?.aborted) throw new ExportCancelled();
			const canvas = document.createElement('canvas');
			canvas.width = tile.w;
			canvas.height = tile.h;
			const context = canvas.getContext('2d');
			if (!context || !isBacked(canvas, context)) {
				failure = `The browser could not allocate a ${tile.w}x${tile.h}px export tile.`;
				failed = true;
				break;
			}
			paintTile(context, scene, plan.scale, tile, images);
			const blob = await encode(canvas);
			canvas.width = 0;
			canvas.height = 0;
			if (!blob) {
				failure = `The browser could not encode a ${tile.w}x${tile.h}px export tile.`;
				failed = true;
				break;
			}
			tiles.push({ blob, x: tile.x, y: tile.y, width: tile.w, height: tile.h });
			onProgress?.({ done: tiles.length, total: plan.tiles.length });
			await breathe();
		}
		if (!failed) return { tiles, width: plan.width, height: plan.height, clamped: plan.clamped || density < 1 };
	}
	throw new Error(failure);
}

/** Joins tiles into one PNG. Gives up with null if the browser can't hold the whole image. */
export async function joinTiles(raster: RenderedRaster): Promise<Blob | null> {
	const [first] = raster.tiles;
	if (raster.tiles.length === 1 && first) return first.blob;
	const canvas = document.createElement('canvas');
	canvas.width = raster.width;
	canvas.height = raster.height;
	const context = canvas.getContext('2d');
	if (!context || !isBacked(canvas, context)) return null;
	for (const tile of raster.tiles) {
		const bitmap = await createImageBitmap(tile.blob);
		context.drawImage(bitmap, tile.x, tile.y);
		bitmap.close();
	}
	return encode(canvas);
}
