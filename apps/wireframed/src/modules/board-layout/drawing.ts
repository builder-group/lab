import { boardPath } from './geometry';
import { boardBox, itemBox } from './sheet';
import type { Board, Box, OutlinePoint, UnitSystem } from './types';
import { formatSize } from './units';

const CORNER_STEPS = 8;

const CATEGORY_TINT: Record<string, string> = {
	battery: 'hsl(145 40% 88%)',
	dcdc: 'hsl(205 60% 90%)',
	acdc: 'hsl(205 60% 90%)',
	'solar-controller': 'hsl(45 90% 86%)',
	inverter: 'hsl(265 45% 90%)',
	fuse: 'hsl(10 75% 91%)',
	busbar: 'hsl(30 60% 88%)',
	monitoring: 'hsl(185 45% 88%)',
	networking: 'hsl(185 45% 88%)',
	distribution: 'hsl(10 40% 90%)',
	relay: 'hsl(210 20% 90%)',
	switch: 'hsl(210 20% 90%)',
	'dc-outlet': 'hsl(210 20% 90%)'
};
export const categoryTint = (category: string | undefined): string => CATEGORY_TINT[category ?? ''] ?? 'hsl(210 15% 93%)';

/** An outline as straight segments, with its rounded corners sampled. For drawing where curves aren't handy. */
export function flattenOutline(points: OutlinePoint[]): { x: number; y: number }[] {
	const count = points.length;
	const flat: { x: number; y: number }[] = [];
	points.forEach((corner, index) => {
		const previous = points[(index - 1 + count) % count] as OutlinePoint;
		const next = points[(index + 1) % count] as OutlinePoint;
		const toPrevious = Math.hypot(previous.x - corner.x, previous.y - corner.y) || 1;
		const toNext = Math.hypot(next.x - corner.x, next.y - corner.y) || 1;
		const radius = Math.min(Math.max(0, corner.r ?? 0), toPrevious / 2, toNext / 2);
		if (radius <= 0) {
			flat.push({ x: corner.x, y: corner.y });
			return;
		}
		const start = { x: corner.x + ((previous.x - corner.x) / toPrevious) * radius, y: corner.y + ((previous.y - corner.y) / toPrevious) * radius };
		const end = { x: corner.x + ((next.x - corner.x) / toNext) * radius, y: corner.y + ((next.y - corner.y) / toNext) * radius };
		for (let step = 0; step <= CORNER_STEPS; step++) {
			const t = step / CORNER_STEPS;
			const a = (1 - t) * (1 - t);
			const b = 2 * (1 - t) * t;
			const c = t * t;
			flat.push({ x: a * start.x + b * corner.x + c * end.x, y: a * start.y + b * corner.y + c * end.y });
		}
	});
	return flat;
}

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PICTURE_MARGIN_MM = 40;
const GAP_BETWEEN_MM = 80;
const FONT = 'Inter, system-ui, sans-serif';

/** The extent of a board with whatever hangs off it, in sheet coordinates. */
function boardExtent(board: Board): Box {
	const boxes = [boardBox(board), ...[...board.items, ...board.trunkingRuns].map((item) => ({ ...itemBox(item), x: board.x + item.xMm, y: board.y + item.yMm }))];
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	return { x: left, y: top, w: Math.max(...boxes.map((box) => box.x + box.w)) - left, h: Math.max(...boxes.map((box) => box.y + box.h)) - top };
}

function boardSvg(board: Board, offsetX: number, offsetY: number, units: UnitSystem, showLabels: boolean): string {
	const parts: string[] = [`<g transform="translate(${offsetX} ${offsetY})">`];
	const title = Math.max(14, Math.min(32, board.dimensions.widthMm / 40));
	parts.push(`<text x="0" y="${-title * 0.5}" font-family="${FONT}" font-size="${title}" font-weight="600" fill="#1f2a37">${escapeXml(board.name)}</text>`);
	parts.push(`<path d="${boardPath(board.shape, board.dimensions)}" fill="#efe6d4" stroke="#6b5a3a" stroke-width="2"/>`);
	for (const run of board.trunkingRuns) {
		const dash = run.style === 'cable-slot' ? ' stroke-dasharray="8 5"' : '';
		parts.push(`<rect x="${run.xMm}" y="${run.yMm}" width="${run.widthMm}" height="${run.heightMm}" rx="2" fill="#d8dde3" stroke="#7a8794" stroke-width="1"${dash}/>`);
		if (run.style === 'slotted') {
			const across = run.orientation === 'horizontal';
			const length = across ? run.widthMm : run.heightMm;
			for (let at = 15; at < length - 5; at += 20) {
				parts.push(
					across
						? `<line x1="${run.xMm + at}" y1="${run.yMm + 4}" x2="${run.xMm + at}" y2="${run.yMm + run.heightMm - 4}" stroke="#a3adb7" stroke-width="1"/>`
						: `<line x1="${run.xMm + 4}" y1="${run.yMm + at}" x2="${run.xMm + run.widthMm - 4}" y2="${run.yMm + at}" stroke="#a3adb7" stroke-width="1"/>`
				);
			}
		}
	}
	for (const item of board.items) {
		parts.push(`<rect x="${item.xMm}" y="${item.yMm}" width="${item.widthMm}" height="${item.heightMm}" rx="3" fill="${categoryTint(item.category)}" stroke="#1f2a37" stroke-width="1.5"/>`);
		if (!showLabels) continue;
		const size = Math.max(7, Math.min(13, item.heightMm / 4, item.widthMm / 8));
		const middle = item.xMm + item.widthMm / 2;
		const chars = Math.max(3, Math.floor(item.widthMm / (size * 0.55)));
		const label = item.label.length > chars ? `${item.label.slice(0, chars - 1)}…` : item.label;
		parts.push(`<text x="${middle}" y="${item.yMm + item.heightMm / 2}" font-family="${FONT}" font-size="${size}" font-weight="500" text-anchor="middle" fill="#1f2a37">${escapeXml(label)}</text>`);
		if (item.heightMm > size * 3) {
			parts.push(
				`<text x="${middle}" y="${item.yMm + item.heightMm / 2 + size * 1.2}" font-family="${FONT}" font-size="${size * 0.8}" text-anchor="middle" fill="#5b6773">${escapeXml(formatSize(item.widthMm, item.heightMm, units))}</text>`
			);
		}
	}
	parts.push('</g>');
	return parts.join('');
}

/** A picture of boards, side by side in their export order. Sizes are in millimetres. */
export function boardsPicture(boards: Board[], units: UnitSystem, showLabels: boolean): { svg: string; widthMm: number; heightMm: number } {
	let x = PICTURE_MARGIN_MM;
	const drawn: string[] = [];
	let tallest = 0;
	for (const board of boards) {
		const extent = boardExtent(board);
		drawn.push(boardSvg(board, x + (board.x - extent.x), PICTURE_MARGIN_MM + (board.y - extent.y), units, showLabels));
		x += extent.w + GAP_BETWEEN_MM;
		tallest = Math.max(tallest, extent.h);
	}
	const widthMm = x - GAP_BETWEEN_MM + PICTURE_MARGIN_MM;
	const heightMm = tallest + PICTURE_MARGIN_MM * 2;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthMm} ${heightMm}"><rect width="${widthMm}" height="${heightMm}" fill="#ffffff"/>${drawn.join('')}</svg>`;
	return { svg, widthMm, heightMm };
}

const PICTURE_PX_PER_MM = 4;
const CANVAS_MAX_SIDE = 16384;
const CANVAS_MAX_AREA = 268_435_456;

/** Pixel size for a picture: 4 px per mm, reduced to what a browser's canvas can hold. */
export function picturePixels(widthMm: number, heightMm: number): { width: number; height: number; reduced: boolean } {
	const scale = Math.min(PICTURE_PX_PER_MM, CANVAS_MAX_SIDE / widthMm, CANVAS_MAX_SIDE / heightMm, Math.sqrt(CANVAS_MAX_AREA / (widthMm * heightMm)));
	return { width: Math.round(widthMm * scale), height: Math.round(heightMm * scale), reduced: scale < PICTURE_PX_PER_MM };
}

/** Paints a picture of boards to a PNG. */
export async function renderBoardsPng(boards: Board[], units: UnitSystem, showLabels: boolean): Promise<{ blob: Blob; width: number; height: number; reduced: boolean }> {
	const { svg, widthMm, heightMm } = boardsPicture(boards, units, showLabels);
	const { width, height, reduced } = picturePixels(widthMm, heightMm);
	const sized = svg.replace('<svg ', `<svg width="${width}" height="${height}" `);
	const image = new Image();
	const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
	try {
		await new Promise<void>((resolve, reject) => {
			image.onload = () => resolve();
			image.onerror = () => reject(new Error('the drawing could not be painted'));
			image.src = url;
		});
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext('2d');
		if (!context) throw new Error('this browser has no canvas');
		context.drawImage(image, 0, 0);
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
		if (!blob) throw new Error('this browser could not make the picture');
		return { blob, width, height, reduced };
	} finally {
		URL.revokeObjectURL(url);
	}
}
