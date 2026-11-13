import type { Point, Rect } from '@/modules/diagram/types';

// The one drawing behind every export. Builders add primitives to a scene, and the SVG, canvas
// and DXF writers each turn those primitives into their own format.

/** Layer names. DXF uppercases them, as R12 requires. */
export const LAYERS = {
	background: 'WF-BACKGROUND',
	grid: 'WF-GRID',
	zones: 'WF-ZONES',
	zoneLabels: 'WF-ZONE-LABELS',
	wire: (sizeTag: string | null): string => (sizeTag ? `WF-WIRE-${sizeTag}` : 'WF-WIRE'),
	wireLabels: 'WF-WIRE-LABELS',
	wireNumbers: 'WF-WIRE-NUMBERS',
	bundles: 'WF-BUNDLES',
	componentArt: 'WF-COMPONENT-ART',
	componentOutline: 'WF-COMPONENT-OUTLINE',
	componentLabels: 'WF-COMPONENT-LABELS',
	ports: 'WF-PORTS',
	portLabels: 'WF-PORT-LABELS',
	images: 'WF-IMAGES',
	shapes: 'WF-SHAPES',
	text: 'WF-TEXT',
	seams: 'WF-SEAMS',
	titleBlock: 'WF-TITLE-BLOCK',
	watermark: 'WF-WATERMARK'
} as const;

/** Only for CAD, where people freeze the artwork to get an outline drawing. */
export const HIDDEN_WHEN_DRAWN = new Set<string>([LAYERS.componentOutline]);

export type Matrix = readonly [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export interface Stroke {
	color: string;
	width: number;
	dash?: number[];
	cap?: 'butt' | 'round' | 'square';
	join?: 'miter' | 'round' | 'bevel';
}

interface ItemBase {
	layer: string;
	transform?: Matrix;
	opacity?: number;
}

export interface Subpath {
	points: Point[];
	closed: boolean;
}

export interface PathItem extends ItemBase {
	kind: 'path';
	subpaths: Subpath[];
	fill?: string;
	stroke?: Stroke;
}

export interface EllipseItem extends ItemBase {
	kind: 'ellipse';
	cx: number;
	cy: number;
	rx: number;
	ry: number;
	fill?: string;
	stroke?: Stroke;
}

export interface TextItem extends ItemBase {
	kind: 'text';
	x: number;
	y: number;
	text: string;
	size: number;
	weight?: number;
	anchor?: 'start' | 'middle' | 'end';
	color: string;
	italic?: boolean;
	underline?: boolean;
	/** A text box's words, which are monospaced and keep their spaces. */
	mono?: boolean;
	/** A halo behind the letters, so labels stay readable over wires. */
	halo?: { color: string; width: number };
}

export interface ImageItem extends ItemBase {
	kind: 'image';
	href: string;
	x: number;
	y: number;
	width: number;
	height: number;
	fit: 'fill' | 'meet';
	/** Set for catalogue artwork, so CAD output can trace its vectors. */
	shape?: string;
}

export interface GridItem extends ItemBase {
	kind: 'grid';
	spacing: number;
	radius: number;
	color: string;
}

export type SceneItem = PathItem | EllipseItem | TextItem | ImageItem | GridItem;

export interface Scene {
	bounds: Rect;
	items: SceneItem[];
	/** Each catalogue shape's SVG source, by shape id. */
	artwork: Map<string, string>;
}

export function multiply(a: Matrix, b: Matrix): Matrix {
	return [
		a[0] * b[0] + a[2] * b[1],
		a[1] * b[0] + a[3] * b[1],
		a[0] * b[2] + a[2] * b[3],
		a[1] * b[2] + a[3] * b[3],
		a[0] * b[4] + a[2] * b[5] + a[4],
		a[1] * b[4] + a[3] * b[5] + a[5]
	];
}

export const applyMatrix = (matrix: Matrix, point: Point): Point => ({
	x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
	y: matrix[1] * point.x + matrix[3] * point.y + matrix[5]
});

export const translation = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const scaling = (x: number, y: number): Matrix => [x, 0, 0, y, 0, 0];

export function rotation(degrees: number): Matrix {
	const radians = (degrees * Math.PI) / 180;
	return [Math.cos(radians), Math.sin(radians), -Math.sin(radians), Math.cos(radians), 0, 0];
}

export const rectPoints = (x: number, y: number, width: number, height: number): Point[] => [
	{ x, y },
	{ x: x + width, y },
	{ x: x + width, y: y + height },
	{ x, y: y + height }
];

const CORNER_STEPS = 6;

/** A rectangle's outline with rounded corners. */
export function roundedRectPoints(x: number, y: number, width: number, height: number, radius: number): Point[] {
	const r = Math.min(radius, width / 2, height / 2);
	if (r <= 0) return rectPoints(x, y, width, height);
	const centres: [number, number, number][] = [
		[x + width - r, y + r, -90],
		[x + width - r, y + height - r, 0],
		[x + r, y + height - r, 90],
		[x + r, y + r, 180]
	];
	return centres.flatMap(([cx, cy, start]) =>
		Array.from({ length: CORNER_STEPS + 1 }, (_, step) => {
			const angle = ((start + (step / CORNER_STEPS) * 90) * Math.PI) / 180;
			return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
		})
	);
}

export function ellipsePoints(cx: number, cy: number, rx: number, ry: number, steps = 72): Point[] {
	return Array.from({ length: steps }, (_, step) => {
		const angle = (step / steps) * Math.PI * 2;
		return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
	});
}

export function rectPath(
	layer: string,
	box: Rect,
	style: { fill?: string; stroke?: Stroke; radius?: number; transform?: Matrix; opacity?: number }
): PathItem {
	const { fill, stroke, radius, transform, opacity } = style;
	return {
		kind: 'path',
		layer,
		subpaths: [{ points: roundedRectPoints(box.x, box.y, box.width, box.height, radius ?? 0), closed: true }],
		...(fill ? { fill } : {}),
		...(stroke ? { stroke } : {}),
		...(transform ? { transform } : {}),
		...(opacity !== undefined ? { opacity } : {})
	};
}

/** A rough text width, close enough to fit labels. Same 0.55 em the title block uses. */
export const textWidth = (text: string, size: number): number => text.length * size * 0.55;

export function ellipsize(text: string, width: number, size: number): string {
	const room = Math.max(1, Math.floor(width / (size * 0.55)));
	if (text.length <= room) return text;
	return room <= 1 ? text.slice(0, 1) : `${text.slice(0, room - 1)}…`;
}

/** Breaks text into lines of a width, keeping words whole unless one alone is too long. */
export function wrapText(text: string, width: number, size: number): string[] {
	const room = Math.max(1, Math.floor(width / (size * 0.55)));
	const lines: string[] = [];
	let line = '';
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const next = line ? `${line} ${word}` : word;
		if (next.length <= room || !line) {
			line = next;
		} else {
			lines.push(line);
			line = word;
		}
	}
	if (line) lines.push(line);
	return lines;
}

/** The smallest box around an item, in world units. Text is an estimate. */
export function itemBounds(item: SceneItem): Rect | null {
	let points: Point[];
	switch (item.kind) {
		case 'path':
			points = item.subpaths.flatMap((subpath) => subpath.points);
			break;
		case 'ellipse':
			points = [
				{ x: item.cx - item.rx, y: item.cy - item.ry },
				{ x: item.cx + item.rx, y: item.cy + item.ry },
				{ x: item.cx - item.rx, y: item.cy + item.ry },
				{ x: item.cx + item.rx, y: item.cy - item.ry }
			];
			break;
		case 'text': {
			const width = item.mono ? item.text.length * item.size * 0.6 : textWidth(item.text, item.size);
			const left = item.anchor === 'middle' ? item.x - width / 2 : item.anchor === 'end' ? item.x - width : item.x;
			points = [
				{ x: left, y: item.y - item.size },
				{ x: left + width, y: item.y + item.size * 0.3 }
			];
			break;
		}
		case 'image':
			points = rectPoints(item.x, item.y, item.width, item.height);
			break;
		case 'grid':
			return null;
	}
	const placed = item.transform ? points.map((point) => applyMatrix(item.transform as Matrix, point)) : points;
	const pad = item.kind === 'path' || item.kind === 'ellipse' ? (item.stroke?.width ?? 0) / 2 : 0;
	const xs = placed.map((point) => point.x);
	const ys = placed.map((point) => point.y);
	const x = Math.min(...xs) - pad;
	const y = Math.min(...ys) - pad;
	return { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y };
}

export const rectsOverlap = (a: Rect, b: Rect): boolean =>
	a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;

export interface Rgba {
	r: number;
	g: number;
	b: number;
	a: number;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const chroma = (1 - Math.abs(2 * l - 1)) * s;
	const part = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
	const base = l - chroma / 2;
	const sector = Math.floor((((h % 360) + 360) % 360) / 60);
	const [r, g, b] = (
		[
			[chroma, part, 0],
			[part, chroma, 0],
			[0, chroma, part],
			[0, part, chroma],
			[part, 0, chroma],
			[chroma, 0, part]
		] as const
	)[sector] ?? [0, 0, 0];
	return [Math.round((r + base) * 255), Math.round((g + base) * 255), Math.round((b + base) * 255)];
}

/** Reads the colour forms the drawing uses, for writers that can't take CSS. */
export function parseColor(color: string): Rgba | null {
	const value = color.trim().toLowerCase();
	const named: Record<string, Rgba> = {
		white: { r: 255, g: 255, b: 255, a: 1 },
		black: { r: 0, g: 0, b: 0, a: 1 },
		transparent: { r: 0, g: 0, b: 0, a: 0 }
	};
	if (named[value]) return named[value];
	const hex = /^#([0-9a-f]{3,8})$/.exec(value)?.[1];
	if (hex) {
		const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join('') : hex;
		return {
			r: Number.parseInt(full.slice(0, 2), 16),
			g: Number.parseInt(full.slice(2, 4), 16),
			b: Number.parseInt(full.slice(4, 6), 16),
			a: full.length === 8 ? Number.parseInt(full.slice(6, 8), 16) / 255 : 1
		};
	}
	const numbers = /^(hsla?|rgba?)\(([^)]+)\)$/.exec(value);
	if (!numbers) return null;
	const parts = (numbers[2] as string).split(/[\s,/]+/).filter(Boolean);
	const amount = (index: number): number => Number.parseFloat(parts[index] ?? '0');
	const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? amount(3) / 100 : amount(3);
	if ((numbers[1] as string).startsWith('rgb')) return { r: amount(0), g: amount(1), b: amount(2), a: alpha };
	const [r, g, b] = hslToRgb(amount(0), amount(1) / 100, amount(2) / 100);
	return { r, g, b, a: alpha };
}
