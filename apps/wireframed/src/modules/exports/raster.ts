import type { Rect } from '@/modules/diagram/types';

// How big a raster export can be. A page is painted in tiles,
// so A0 at 300 DPI (140 MP) never needs one enormous canvas.

const MM_PER_INCH = 25.4;
export const PRINT_DPI = 300;
export const PDF_MARGIN_MM = 10;
const MAX_TILE_EDGE = 8192;
const MAX_TILES = 64;
const DEFAULT_SCALE = 4;

export type RasterFormat = 'png' | 'pdf';

export interface RasterLimits {
	maxPdfPixels: number;
	maxPngPixels: number;
	maxPngEdge: number;
	tileMaxPixels: number;
}

export const DESKTOP_LIMITS: RasterLimits = {
	maxPdfPixels: 160_000_000,
	maxPngPixels: 145_000_000,
	maxPngEdge: 16384,
	tileMaxPixels: 24_000_000
};
const LOW_MEMORY_PNG_PIXELS = 64_000_000;
export const MOBILE_LIMITS: RasterLimits = {
	maxPdfPixels: 24_000_000,
	maxPngPixels: 12_000_000,
	maxPngEdge: 4096,
	tileMaxPixels: 4_000_000
};

export function rasterLimits(): RasterLimits {
	if (typeof navigator === 'undefined') return DESKTOP_LIMITS;
	const agent = navigator.userAgent || '';
	const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
	const isSmallDevice =
		/iPhone|iPod|iPad|Android|Mobile/i.test(agent) ||
		(/Macintosh/.test(agent) && navigator.maxTouchPoints > 1) ||
		(typeof memory === 'number' && memory > 0 && memory <= 4);
	if (isSmallDevice) return MOBILE_LIMITS;
	return typeof memory === 'number' && memory > 0 && memory < 8
		? { ...DESKTOP_LIMITS, maxPngPixels: LOW_MEMORY_PNG_PIXELS }
		: DESKTOP_LIMITS;
}

/** What a sheet's width measures once a format's margins are taken off. */
export const drawnWidthMm = (sheetWidthMm: number, format: RasterFormat): number =>
	format === 'pdf' ? sheetWidthMm - 2 * PDF_MARGIN_MM : sheetWidthMm;

/** Whether a sheet of this shape can reach full print density on this device. */
export function sheetFitsAtPrintDensity(
	widthMm: number,
	aspect: number,
	format: RasterFormat = 'pdf',
	limits: RasterLimits = rasterLimits()
): boolean {
	const width = (widthMm / MM_PER_INCH) * PRINT_DPI;
	const height = aspect > 0 ? width / aspect : width;
	if (format === 'png' && Math.max(width, height) > limits.maxPngEdge) return false;
	return width * height <= (format === 'png' ? limits.maxPngPixels : limits.maxPdfPixels);
}

export interface Tile {
	col: number;
	row: number;
	x: number;
	y: number;
	w: number;
	h: number;
}

const stops = (length: number, parts: number): number[] =>
	Array.from({ length: parts + 1 }, (_, index) => Math.round((index * length) / parts));

export function tileGrid(
	width: number,
	height: number,
	maxEdge = MAX_TILE_EDGE,
	maxPixels = DESKTOP_LIMITS.tileMaxPixels
): { cols: number; rows: number; tiles: Tile[] } {
	const wide = Math.max(1, Math.floor(width));
	const tall = Math.max(1, Math.floor(height));
	let cols = Math.max(1, Math.ceil(wide / maxEdge));
	let rows = Math.max(1, Math.ceil(tall / maxEdge));
	while (Math.ceil(wide / cols) * Math.ceil(tall / rows) > maxPixels && cols * rows < MAX_TILES) {
		if (wide / cols >= tall / rows) cols += 1;
		else rows += 1;
	}
	const across = stops(wide, cols);
	const down = stops(tall, rows);
	const tiles: Tile[] = [];
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) {
			const x = across[col] as number;
			const y = down[row] as number;
			tiles.push({
				col,
				row,
				x,
				y,
				w: Math.max(1, (across[col + 1] as number) - x),
				h: Math.max(1, (down[row + 1] as number) - y)
			});
		}
	}
	return { cols, rows, tiles };
}

export interface RasterPlanInput {
	bounds: Pick<Rect, 'width' | 'height'>;
	format: RasterFormat;
	/** The drawn width on paper. The drawing gets 300 DPI across it. */
	pageWidthMm?: number | null;
	/** Pixels on the long edge, when there's no sheet. */
	targetLongPx?: number | null;
	/** Below 1 when an earlier attempt failed to allocate. */
	density?: number;
	limits?: RasterLimits;
}

export interface RasterPlan {
	scale: number;
	width: number;
	height: number;
	/** True when the budget stopped it reaching the asked-for density. */
	clamped: boolean;
	cols: number;
	rows: number;
	tiles: Tile[];
}

export function rasterPlan(input: RasterPlanInput): RasterPlan {
	const { bounds, format, pageWidthMm, targetLongPx, limits = rasterLimits() } = input;
	const budget = format === 'pdf' ? limits.maxPdfPixels : limits.maxPngPixels;
	const density = input.density && input.density > 0 && input.density <= 1 ? input.density : 1;
	const width = bounds.width > 0 ? bounds.width : 1;
	const height = bounds.height > 0 ? bounds.height : 1;
	let scale = DEFAULT_SCALE;
	if (targetLongPx && targetLongPx > 0) scale = targetLongPx / Math.max(width, height);
	if (pageWidthMm && pageWidthMm > 0) scale = ((pageWidthMm / MM_PER_INCH) * PRINT_DPI) / width;
	scale *= density;
	const wanted = scale;
	scale = Math.min(scale, Math.sqrt(budget / (width * height)));
	if (format === 'png') scale = Math.min(scale, limits.maxPngEdge / width, limits.maxPngEdge / height);
	scale = Math.max(scale, 1 / Math.max(width, height));
	const pixelWidth = Math.max(1, Math.floor(width * scale));
	const pixelHeight = Math.max(1, Math.floor(height * scale));
	const { cols, rows, tiles } = tileGrid(pixelWidth, pixelHeight, MAX_TILE_EDGE, limits.tileMaxPixels);
	return { scale, width: pixelWidth, height: pixelHeight, clamped: scale < wanted - 1e-9, cols, rows, tiles };
}

const PNG_BYTES_PER_MEGAPIXEL = 0.22;

/** A rough size for the page: "~4 MB". */
export function estimatedSize(plan: Pick<RasterPlan, 'width' | 'height'>): string {
	const megabytes = ((plan.width * plan.height) / 1e6) * PNG_BYTES_PER_MEGAPIXEL;
	if (megabytes >= 1) return `~${megabytes.toFixed(megabytes >= 10 ? 0 : 1)} MB`;
	return `~${Math.round(megabytes * 1000)} KB`;
}
