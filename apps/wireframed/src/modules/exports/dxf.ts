import type { Point, Rect } from '@/modules/diagram/types';
import { traceShape } from './svg-trace';
import {
	applyMatrix,
	ellipsePoints,
	IDENTITY,
	LAYERS,
	parseColor,
	rectPoints,
	type Matrix,
	type Scene,
	type SceneItem
} from './scene';

// An ASCII DXF in AutoCAD R12 form: the one version every CAD tool reads, and simple enough to
// write in full. R12 has no raster entity, so pictures come out as an outlined frame with a cross.

const AUTOCAD_RED = 1;
const AUTOCAD_YELLOW = 2;
const AUTOCAD_GREEN = 3;
const AUTOCAD_BLUE = 5;
const AUTOCAD_WHITE = 7;
const AUTOCAD_GREY = 8;

const ACI_SHADES = [255, 204, 153, 127, 76];

/** A hue from 0 to 360 at full colour, as AutoCAD's wheel has it. */
function wheelColour(hue: number): [number, number, number] {
	const part = (offset: number): number => Math.round(255 * Math.max(0, Math.min(1, 2 - Math.abs(((hue + offset) % 360) / 60 - 2))));
	return [part(120), part(0), part(240)];
}

/** AutoCAD's fixed colours: the named ones, 240 from its wheel, and six greys. */
const ACI_BASE: [number, number, number, number][] = [
	[1, 255, 0, 0],
	[2, 255, 255, 0],
	[3, 0, 255, 0],
	[4, 0, 255, 255],
	[5, 0, 0, 255],
	[6, 255, 0, 255],
	[7, 0, 0, 0],
	[7, 255, 255, 255],
	[8, 128, 128, 128],
	[9, 192, 192, 192],
	...Array.from({ length: 24 }, (_, step) => step).flatMap((step): [number, number, number, number][] => {
		const full = wheelColour(step * 15);
		return ACI_SHADES.flatMap((value, shade): [number, number, number, number][] => {
			const strong = full.map((channel) => Math.round((channel * value) / 255)) as [number, number, number];
			const pale = full.map((channel) => Math.round(((channel + 255) / 2) * (value / 255))) as [number, number, number];
			return [
				[10 * (step + 1) + shade * 2, ...strong],
				[10 * (step + 1) + shade * 2 + 1, ...pale]
			];
		});
	}),
	[250, 51, 51, 51],
	[251, 80, 80, 80],
	[252, 105, 105, 105],
	[253, 130, 130, 130],
	[254, 190, 190, 190],
	[255, 255, 255, 255]
];

const hueOf = (r: number, g: number, b: number): number | null => {
	const high = Math.max(r, g, b);
	const spread = high - Math.min(r, g, b);
	if (spread < 16) return null;
	const sector = high === r ? ((g - b) / spread + 6) % 6 : high === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
	return sector * 60;
};

const HUE_WEIGHT = 20;

/**
 * The nearest AutoCAD colour number, keeping a colour in its family: a red cable has to stay red,
 * even where an orange happens to be closer by the numbers. 7 prints black on paper and white on a
 * dark model space.
 */
export function nearestAci(color: string): number {
	const rgb = parseColor(color);
	if (!rgb) return AUTOCAD_WHITE;
	const hue = hueOf(rgb.r, rgb.g, rgb.b);
	let best = AUTOCAD_WHITE;
	let bestDistance = Infinity;
	for (const [index, r, g, b] of ACI_BASE) {
		const otherHue = hueOf(r, g, b);
		const apart = hue === null || otherHue === null ? 0 : Math.min(Math.abs(hue - otherHue), 360 - Math.abs(hue - otherHue));
		const distance = (rgb.r - r) ** 2 + (rgb.g - g) ** 2 + (rgb.b - b) ** 2 + HUE_WEIGHT * apart ** 2;
		if (distance < bestDistance) {
			best = index;
			bestDistance = distance;
		}
	}
	return best;
}

export const dxfLayerName = (layer: string): string => layer.toUpperCase().replace(/[^A-Z0-9_$-]/g, '_').slice(0, 31);

const LAYER_COLORS: Record<string, number> = {
	[LAYERS.background]: AUTOCAD_WHITE,
	[LAYERS.grid]: 254,
	[LAYERS.zones]: AUTOCAD_GREY,
	[LAYERS.zoneLabels]: AUTOCAD_GREY,
	[LAYERS.wireLabels]: AUTOCAD_GREEN,
	[LAYERS.wireNumbers]: AUTOCAD_GREEN,
	[LAYERS.bundles]: AUTOCAD_GREY,
	[LAYERS.componentArt]: AUTOCAD_GREY,
	[LAYERS.componentOutline]: AUTOCAD_WHITE,
	[LAYERS.componentLabels]: AUTOCAD_WHITE,
	[LAYERS.ports]: AUTOCAD_YELLOW,
	[LAYERS.portLabels]: AUTOCAD_YELLOW,
	[LAYERS.images]: AUTOCAD_BLUE,
	[LAYERS.shapes]: AUTOCAD_WHITE,
	[LAYERS.text]: AUTOCAD_WHITE,
	[LAYERS.seams]: AUTOCAD_GREY,
	[LAYERS.titleBlock]: AUTOCAD_WHITE,
	[LAYERS.watermark]: AUTOCAD_GREY
};

// R12 text is ASCII here, with AutoCAD's own escape for anything else. ^ and % start codes in R12.
function dxfText(text: string): string {
	let out = '';
	for (const char of text.replaceAll('%%', '%%%').replace(/[\r\n]+/g, ' ').replaceAll('^', '^ ')) {
		const code = char.codePointAt(0) as number;
		if (code < 32) continue;
		if (code < 127) {
			out += char;
		} else if (code <= 0xffff) {
			out += `\\U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
		} else {
			out += '?';
		}
	}
	return out;
}

class Writer {
	readonly lines: string[] = [];

	pair(code: number, value: string | number): void {
		this.lines.push(String(code).padStart(3, ' '), typeof value === 'number' ? formatNumber(value) : value);
	}
}

const formatNumber = (value: number): string => (Number.isInteger(value) ? String(value) : String(Math.round(value * 10000) / 10000));

export interface DxfOptions {
	/** Millimetres per canvas unit, so a sheet opens at its real size. Defaults to one unit, one mm. */
	unitScale?: number;
}

interface Placer {
	x: (x: number) => number;
	y: (y: number) => number;
	length: (value: number) => number;
}

// Liang-Barsky, so a region can end partway along a wire.
function clipSegment(a: Point, b: Point, box: Rect): [Point, Point] | null {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	let low = 0;
	let high = 1;
	const edges: [number, number][] = [
		[-dx, a.x - box.x],
		[dx, box.x + box.width - a.x],
		[-dy, a.y - box.y],
		[dy, box.y + box.height - a.y]
	];
	for (const [p, q] of edges) {
		if (p === 0) {
			if (q < 0) return null;
			continue;
		}
		const r = q / p;
		if (p < 0) low = Math.max(low, r);
		else high = Math.min(high, r);
		if (low > high) return null;
	}
	return [
		{ x: a.x + low * dx, y: a.y + low * dy },
		{ x: a.x + high * dx, y: a.y + high * dy }
	];
}

/** Splits a polyline into the runs that stay inside a box. */
export function clipPolyline(points: Point[], closed: boolean, box: Rect): { points: Point[]; closed: boolean }[] {
	const inside = (point: Point): boolean =>
		point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
	if (points.every(inside)) return [{ points, closed }];
	const runs: { points: Point[]; closed: boolean }[] = [];
	let run: Point[] = [];
	const segments = closed ? points.length : points.length - 1;
	for (let index = 0; index < segments; index++) {
		const clipped = clipSegment(points[index] as Point, points[(index + 1) % points.length] as Point, box);
		if (!clipped) {
			if (run.length > 1) runs.push({ points: run, closed: false });
			run = [];
			continue;
		}
		const [from, to] = clipped;
		const last = run[run.length - 1];
		if (!last || Math.hypot(last.x - from.x, last.y - from.y) > 1e-6) {
			if (run.length > 1) runs.push({ points: run, closed: false });
			run = [from];
		}
		run.push(to);
	}
	if (run.length > 1) runs.push({ points: run, closed: false });
	return runs;
}

/** Writes a scene to DXF text, one entity at a time, in millimetres with y pointing up. */
export function sceneToDxf(scene: Scene, options: DxfOptions = {}): { dxf: string; entities: number; layers: string[] } {
	const unit = options.unitScale && options.unitScale > 0 ? options.unitScale : 1;
	const { bounds } = scene;
	const place: Placer = {
		x: (x) => (x - bounds.x) * unit,
		y: (y) => (bounds.y + bounds.height - y) * unit,
		length: (value) => value * unit
	};
	const entities = new Writer();
	let count = 0;
	const usedLayers = new Set<string>([LAYERS.componentOutline]);
	const usedTypes = new Map<string, number[]>();

	const lineTypeFor = (dash: number[] | undefined): string => {
		if (!dash?.length) return 'CONTINUOUS';
		const name = `WF-DASH-${dash.join('-')}`.replace(/\./g, '_');
		usedTypes.set(name, dash);
		return name;
	};

	const writePolyline = (layer: string, points: Point[], closed: boolean, color: number, lineType: string): void => {
		if (points.length < 2) return;
		usedLayers.add(layer);
		entities.pair(0, 'POLYLINE');
		entities.pair(8, dxfLayerName(layer));
		if (lineType !== 'CONTINUOUS') entities.pair(6, lineType);
		entities.pair(62, color);
		entities.pair(66, 1);
		entities.pair(10, 0);
		entities.pair(20, 0);
		entities.pair(30, 0);
		entities.pair(70, closed ? 1 : 0);
		for (const point of points) {
			entities.pair(0, 'VERTEX');
			entities.pair(8, dxfLayerName(layer));
			entities.pair(10, place.x(point.x));
			entities.pair(20, place.y(point.y));
			entities.pair(30, 0);
		}
		entities.pair(0, 'SEQEND');
		entities.pair(8, dxfLayerName(layer));
		count += 1;
	};

	const writeClipped = (layer: string, points: Point[], closed: boolean, color: number, lineType: string): void => {
		for (const run of clipPolyline(points, closed, bounds)) writePolyline(layer, run.points, run.closed, color, lineType);
	};

	const inRegion = (point: Point): boolean =>
		point.x >= bounds.x && point.x <= bounds.x + bounds.width && point.y >= bounds.y && point.y <= bounds.y + bounds.height;

	const writeText = (item: Extract<SceneItem, { kind: 'text' }>): void => {
		const matrix = item.transform ?? IDENTITY;
		const anchor = applyMatrix(matrix, { x: item.x, y: item.y });
		if (!inRegion(anchor) || !item.text.trim()) return;
		const scaleY = Math.hypot(matrix[2], matrix[3]);
		const size = item.size * scaleY;
		usedLayers.add(item.layer);
		const align = item.anchor === 'middle' ? 1 : item.anchor === 'end' ? 2 : 0;
		// DXF's y runs up, the page's down. Text angles turn the other way.
		const degrees = -(Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI;
		// CAD text is roughly 0.75 em tall from cap height, so match the look rather than the number.
		const height = place.length(size * 0.72);
		entities.pair(0, 'TEXT');
		entities.pair(8, dxfLayerName(item.layer));
		entities.pair(62, nearestAci(item.color));
		entities.pair(10, place.x(anchor.x));
		entities.pair(20, place.y(anchor.y));
		entities.pair(30, 0);
		entities.pair(40, Math.max(height, 0.01));
		entities.pair(1, dxfText(item.text));
		if (Math.abs(degrees) > 1e-6) entities.pair(50, degrees);
		if (align !== 0) {
			entities.pair(72, align);
			entities.pair(11, place.x(anchor.x));
			entities.pair(21, place.y(anchor.y));
			entities.pair(31, 0);
		}
		count += 1;
	};

	const writeItem = (item: SceneItem): void => {
		const matrix: Matrix = item.transform ?? IDENTITY;
		switch (item.kind) {
			case 'path': {
				const color = item.stroke ? nearestAci(item.stroke.color) : item.fill ? nearestAci(item.fill) : AUTOCAD_WHITE;
				const lineType = lineTypeFor(item.stroke?.dash);
				for (const { points, closed } of item.subpaths) {
					writeClipped(item.layer, points.map((point) => applyMatrix(matrix, point)), closed, color, lineType);
				}
				break;
			}
			case 'ellipse': {
				const color = item.fill ? nearestAci(item.fill) : item.stroke ? nearestAci(item.stroke.color) : AUTOCAD_WHITE;
				const centre = applyMatrix(matrix, { x: item.cx, y: item.cy });
				const uniform = Math.abs(Math.hypot(matrix[0], matrix[1]) - Math.hypot(matrix[2], matrix[3])) < 1e-6;
				const isInside =
					inRegion({ x: centre.x - item.rx, y: centre.y - item.ry }) && inRegion({ x: centre.x + item.rx, y: centre.y + item.ry });
				if (Math.abs(item.rx - item.ry) < 1e-6 && uniform && isInside) {
					usedLayers.add(item.layer);
					entities.pair(0, 'CIRCLE');
					entities.pair(8, dxfLayerName(item.layer));
					entities.pair(62, color);
					entities.pair(10, place.x(centre.x));
					entities.pair(20, place.y(centre.y));
					entities.pair(30, 0);
					entities.pair(40, place.length(item.rx * Math.hypot(matrix[0], matrix[1])));
					count += 1;
				} else {
					writeClipped(
						item.layer,
						ellipsePoints(item.cx, item.cy, item.rx, item.ry).map((point) => applyMatrix(matrix, point)),
						true,
						color,
						lineTypeFor(item.stroke?.dash)
					);
				}
				break;
			}
			case 'text':
				writeText(item);
				break;
			case 'image': {
				const source = item.shape ? scene.artwork.get(item.shape) : undefined;
				if (source) {
					for (const traced of traceShape(source, item, item.layer, item.transform)) writeItem(traced);
					break;
				}
				// A picture can't go in an R12 file, so leave its frame and a cross to mark the spot.
				const corners = rectPoints(item.x, item.y, item.width, item.height).map((point) => applyMatrix(matrix, point));
				writeClipped(item.layer, corners, true, AUTOCAD_BLUE, 'CONTINUOUS');
				writeClipped(item.layer, [corners[0] as Point, corners[2] as Point], false, AUTOCAD_BLUE, 'CONTINUOUS');
				writeClipped(item.layer, [corners[1] as Point, corners[3] as Point], false, AUTOCAD_BLUE, 'CONTINUOUS');
				break;
			}
			case 'grid': {
				usedLayers.add(item.layer);
				const color = nearestAci(item.color);
				const firstColumn = Math.ceil(bounds.x / item.spacing);
				const firstRow = Math.ceil(bounds.y / item.spacing);
				for (let row = firstRow; row * item.spacing <= bounds.y + bounds.height; row++) {
					for (let column = firstColumn; column * item.spacing <= bounds.x + bounds.width; column++) {
						entities.pair(0, 'POINT');
						entities.pair(8, dxfLayerName(item.layer));
						entities.pair(62, color);
						entities.pair(10, place.x(column * item.spacing));
						entities.pair(20, place.y(row * item.spacing));
						entities.pair(30, 0);
						count += 1;
					}
				}
				break;
			}
		}
	};

	// A white sheet behind a CAD drawing just hides things, and white reads as black anyway.
	for (const item of scene.items) {
		if (item.layer !== LAYERS.background) writeItem(item);
	}

	const out = new Writer();
	const section = (name: string): void => {
		out.pair(0, 'SECTION');
		out.pair(2, name);
	};
	const endSection = (): void => out.pair(0, 'ENDSEC');
	const width = place.length(bounds.width);
	const height = place.length(bounds.height);

	section('HEADER');
	out.pair(9, '$ACADVER');
	out.pair(1, 'AC1009');
	out.pair(9, '$INSBASE');
	out.pair(10, 0);
	out.pair(20, 0);
	out.pair(30, 0);
	out.pair(9, '$EXTMIN');
	out.pair(10, 0);
	out.pair(20, 0);
	out.pair(30, 0);
	out.pair(9, '$EXTMAX');
	out.pair(10, width);
	out.pair(20, height);
	out.pair(30, 0);
	out.pair(9, '$LIMMIN');
	out.pair(10, 0);
	out.pair(20, 0);
	out.pair(9, '$LIMMAX');
	out.pair(10, width);
	out.pair(20, height);
	endSection();

	section('TABLES');
	out.pair(0, 'TABLE');
	out.pair(2, 'LTYPE');
	out.pair(70, usedTypes.size + 1);
	const writeLineType = (name: string, description: string, dash: number[]): void => {
		out.pair(0, 'LTYPE');
		out.pair(2, name);
		out.pair(70, 0);
		out.pair(3, description);
		out.pair(72, 65);
		out.pair(73, dash.length);
		out.pair(40, dash.reduce((sum, value) => sum + place.length(value), 0));
		dash.forEach((value, index) => out.pair(49, place.length(value) * (index % 2 === 0 ? 1 : -1)));
	};
	writeLineType('CONTINUOUS', 'Solid line', []);
	for (const [name, dash] of usedTypes) writeLineType(name, 'Dashed', dash);
	out.pair(0, 'ENDTAB');

	const layers = [...usedLayers].sort();
	out.pair(0, 'TABLE');
	out.pair(2, 'LAYER');
	out.pair(70, layers.length + 1);
	const writeLayer = (name: string, color: number): void => {
		out.pair(0, 'LAYER');
		out.pair(2, name);
		out.pair(70, 0);
		out.pair(62, color);
		out.pair(6, 'CONTINUOUS');
	};
	writeLayer('0', AUTOCAD_WHITE);
	for (const layer of layers) {
		const color = LAYER_COLORS[layer] ?? (layer.startsWith('WF-WIRE') ? AUTOCAD_RED : AUTOCAD_WHITE);
		// A layer with a negative colour starts switched off.
		writeLayer(dxfLayerName(layer), layer === LAYERS.componentOutline ? -color : color);
	}
	out.pair(0, 'ENDTAB');

	out.pair(0, 'TABLE');
	out.pair(2, 'STYLE');
	out.pair(70, 1);
	out.pair(0, 'STYLE');
	out.pair(2, 'STANDARD');
	out.pair(70, 0);
	out.pair(40, 0);
	out.pair(41, 1);
	out.pair(50, 0);
	out.pair(71, 0);
	out.pair(42, 2.5);
	out.pair(3, 'txt');
	out.pair(4, '');
	out.pair(0, 'ENDTAB');
	endSection();

	section('BLOCKS');
	endSection();

	section('ENTITIES');
	for (const line of entities.lines) out.lines.push(line);
	endSection();
	out.pair(0, 'EOF');

	return { dxf: `${out.lines.join('\r\n')}\r\n`, entities: count, layers: layers.map(dxfLayerName) };
}

