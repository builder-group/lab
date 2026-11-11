import { richTextLines, type TextAlign, type TextRun, hasMarkup } from './richText';
import type { DiagramNode, Point } from './types';

/**
 * The words on and under a part, and how an annotation is styled. The canvas and exports both
 * read these, so they stay the same picture.
 */

const LINE_GAP = 14;
const DEFAULT_LABEL_SIZE = 12;
const DEFAULT_META_SIZE = 10;
const OLD_LABEL_SIZES: Record<string, number> = { small: 9, large: 14 };
const CHAR_WIDTH = 0.55;

export interface LabelLine {
	key: string;
	text: string;
	size: number;
	weight?: number;
	/** The muted colour for specs, rather than the label's ink. */
	isSecondary: boolean;
}

export const nodeLabelSize = (node: DiagramNode): number =>
	Number(node.data['labelFontSizePx']) || OLD_LABEL_SIZES[String(node.data['labelFontSize'])] || DEFAULT_LABEL_SIZE;

const brandText = (node: DiagramNode): string | null => {
	if (node.data['showBrand'] === false) return null;
	const custom = node.data['customBrand'];
	if (typeof custom === 'string' && custom) return custom;
	return node.brand && node.brand !== 'generic' && node.brand !== 'my parts' ? node.brand : null;
};

/** What prints under a part, top to bottom. `specs` reveals the metadata. */
export function nodeLabelLines(node: DiagramNode, show: { names: boolean; specs: boolean; faceCarriesName?: boolean | undefined }): LabelLine[] {
	if (node.type === 'text' || node.type === 'line' || node.type === 'area') return [];
	const lines: LabelLine[] = [];
	const metaSize = Number(node.data['metadataFontSize']) || DEFAULT_META_SIZE;
	if (show.names && !show.faceCarriesName && node.data['showLabel'] !== false && node.label.trim()) lines.push({ key: 'label', text: node.label, size: nodeLabelSize(node), isSecondary: false });
	if (node.subtitle && (node.data['showSubtitle'] === true || show.specs)) lines.push({ key: 'subtitle', text: node.subtitle, size: metaSize, isSecondary: true });
	if (show.specs) {
		const brand = brandText(node);
		if (brand) lines.push({ key: 'brand', text: brand, size: Math.max(9, metaSize - 1), weight: 600, isSecondary: true });
		for (const property of node.modelProperties ?? []) {
			if (property.visible && property.value && property.id !== 'rated-current') lines.push({ key: property.id, text: `${property.name}: ${property.value}`, size: metaSize, isSecondary: true });
		}
	}
	return lines;
}

export const labelLineY = (lines: LabelLine[], index: number, origin: number): number => {
	let y = origin;
	for (let position = 0; position < index; position++) y += Math.max(LINE_GAP, (lines[position] as LabelLine).size + 2);
	return y;
};

export const labelRotationOf = (node: DiagramNode): number => Number(node.data['labelRotation']) || 0;

// Shapes ---------------------------------------------------------------------

export const DASH = [8, 4];

export interface AnnotationStyle {
	fill: string | null;
	fillOpacity: number;
	stroke: string | null;
	strokeWidth: number;
	dash: number[] | null;
	opacity: number;
}

const isDashed = (node: DiagramNode): boolean => node.data['strokeStyle'] === 'dashed';

const DEFAULT_FILL = 'hsl(0 0% 100%)';
const DEFAULT_STROKE = 'hsl(214 20% 88%)';
const LINE_STROKE = 'hsl(215 15% 45%)';
const DEFAULT_ZONE_FILL = '#dbeafe';
const DEFAULT_ZONE_STROKE = '#3b82f6';

/** How rectangles, circles, triangles, lines and zones are drawn, from their data. */
export function annotationStyle(node: DiagramNode): AnnotationStyle {
	const { data } = node;
	const strokeWidth = Number(data['strokeWidth'] ?? (node.type === 'area' || node.type === 'line' ? 2 : 1));
	if (node.type === 'area' && data['fillColor'] === undefined) {
		// Zones saved before they could be styled keep the look they had.
		return { fill: 'hsl(214 20% 88% / 0.25)', fillOpacity: 1, stroke: LINE_STROKE, strokeWidth: 1.5, dash: [6, 4], opacity: 1 };
	}
	if (node.type === 'area') {
		return {
			fill: String(data['fillColor'] ?? DEFAULT_ZONE_FILL),
			fillOpacity: Number(data['opacity'] ?? 25) / 100,
			stroke: strokeWidth > 0 ? String(data['strokeColor'] ?? DEFAULT_ZONE_STROKE) : null,
			strokeWidth,
			dash: isDashed(node) ? DASH : null,
			opacity: 1
		};
	}
	if (node.type === 'line') {
		return { fill: null, fillOpacity: 1, stroke: String(data['strokeColor'] ?? LINE_STROKE), strokeWidth, dash: isDashed(node) ? DASH : null, opacity: Number(data['opacity'] ?? 100) / 100 };
	}
	return {
		fill: String(data['fillColor'] ?? DEFAULT_FILL),
		fillOpacity: 1,
		stroke: strokeWidth > 0 ? String(data['strokeColor'] ?? DEFAULT_STROKE) : null,
		strokeWidth,
		dash: isDashed(node) ? DASH : null,
		opacity: Number(data['opacity'] ?? 100) / 100
	};
}

// Lines ----------------------------------------------------------------------

const ARROW_SIZE = 10;

export function lineEnds(node: DiagramNode): { start: Point; end: Point } {
	const endX = node.data['lineEndX'];
	const endY = node.data['lineEndY'];
	if (typeof endX !== 'number') {
		const middle = node.y + node.height / 2;
		return { start: { x: node.x, y: middle }, end: { x: node.x + node.width, y: middle } };
	}
	return { start: { x: node.x, y: node.y }, end: { x: node.x + endX, y: node.y + (typeof endY === 'number' ? endY : 0) } };
}

/** The triangle drawn at an end of a line, pointing outwards along `direction`. */
export function arrowHead(tip: Point, direction: Point): Point[] {
	const half = ARROW_SIZE / 2;
	return [
		tip,
		{ x: tip.x - direction.x * ARROW_SIZE - direction.y * half, y: tip.y - direction.y * ARROW_SIZE + direction.x * half },
		{ x: tip.x - direction.x * ARROW_SIZE + direction.y * half, y: tip.y - direction.y * ARROW_SIZE - direction.x * half }
	];
}

export function lineArrows(node: DiagramNode): Point[][] {
	const { start, end } = lineEnds(node);
	const length = Math.hypot(end.x - start.x, end.y - start.y) || 1;
	const along = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
	return [
		...(node.data['arrowStart'] === true ? [arrowHead(start, { x: -along.x, y: -along.y })] : []),
		...(node.data['arrowEnd'] === true ? [arrowHead(end, along)] : [])
	];
}

/** A dragged end of a line. Moving the start shifts the node, so the far end stays put. */
export function moveLineEnd(node: DiagramNode, end: 'start' | 'end', to: Point): Pick<DiagramNode, 'x' | 'y' | 'width' | 'height' | 'data'> {
	const ends = lineEnds(node);
	const start = end === 'start' ? to : ends.start;
	const finish = end === 'end' ? to : ends.end;
	const lineEndX = finish.x - start.x;
	const lineEndY = finish.y - start.y;
	return { x: start.x, y: start.y, width: Math.max(Math.abs(lineEndX), 1), height: Math.max(Math.abs(lineEndY), 2), data: { ...node.data, lineEndX, lineEndY } };
}

// Zones ----------------------------------------------------------------------

const ZONE_CHIP = { pad: 6, height: 6, inset: 4 };

export interface ZoneChip {
	x: number;
	y: number;
	width: number;
	height: number;
	text: string;
	size: number;
	color: string;
}

export function zoneChip(node: DiagramNode): ZoneChip | null {
	const text = node.label.replace(/<[^>]*>/g, '').trim();
	if (node.type !== 'area' || node.data['showLabel'] === false || !text) return null;
	const size = Number(node.data['labelFontSizePx']) || DEFAULT_LABEL_SIZE;
	return {
		x: node.x + ZONE_CHIP.inset,
		y: node.y + ZONE_CHIP.inset,
		width: Math.min(text.length * size * CHAR_WIDTH + ZONE_CHIP.pad * 2, node.width - ZONE_CHIP.inset * 2),
		height: size + ZONE_CHIP.height,
		text,
		size,
		color: String(node.data['strokeColor'] ?? DEFAULT_ZONE_STROKE)
	};
}

// Text -----------------------------------------------------------------------

export interface PlacedRun extends TextRun {
	x: number;
	y: number;
}

/** Text boxes are monospaced, so styled runs can sit side by side wherever they're drawn. */
const TEXT_BOX_CHAR_WIDTH = 0.6;
const TEXT_BOX_PADDING = 8;
const TEXT_BOX_MIN_TOP = 4;
const TEXT_BOX_LINE_HEIGHT = 1.35;
/** How far below a line's top its baseline sits, in font sizes. */
const TEXT_BOX_BASELINE = 1.02;
export const MONO_FONT_STACK = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';

const sameStyle = (a: TextRun, b: TextRun): boolean => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline;

/** Breaks one line at spaces to fit, or anywhere in a word too long for a line, dropping the spaces at the break. */
function wrapLine(line: TextRun[], perLine: number): TextRun[][] {
	const chars = line.flatMap((run) => [...run.text].map((char) => ({ ...run, text: char })));
	const lines: TextRun[][] = [];
	let at = 0;
	while (at < chars.length) {
		let end = Math.min(at + perLine, chars.length);
		if (end < chars.length) {
			let space = end;
			while (space > at && chars[space]?.text !== ' ') space--;
			if (space > at) end = space + 1;
		}
		const taken = chars.slice(at, end);
		while (taken[taken.length - 1]?.text === ' ') taken.pop();
		const runs: TextRun[] = [];
		for (const char of taken) {
			const last = runs[runs.length - 1];
			if (last && sameStyle(last, char)) last.text += char.text;
			else runs.push({ ...char });
		}
		if (runs.length > 0) lines.push(runs);
		at = end;
		while (at < chars.length && chars[at]?.text === ' ') at++;
	}
	return lines.length > 0 ? lines : [[{ text: '', bold: false, italic: false, underline: false }]];
}

/** Wraps lines of text to a width at a font size, counting characters as the text box's font is monospaced. */
export function wrapTextLines(lines: TextRun[][], width: number, size: number): TextRun[][] {
	const charWidth = size * TEXT_BOX_CHAR_WIDTH;
	const perLine = Math.max(1, Math.floor(width / charWidth));
	return lines.flatMap((line) => (line.map((run) => run.text).join('').length <= perLine ? [line] : wrapLine(line, perLine)));
}

/** Rich text as positioned runs, wrapped to the box and centred in it, which both the canvas and exports draw. */
export function layoutText(node: DiagramNode): { runs: PlacedRun[]; size: number; color: string; align: TextAlign } {
	const size = Number(node.data['fontSize'] ?? 11);
	const align = (node.data['textAlign'] as TextAlign | undefined) ?? 'left';
	const color = String(node.data['fontColor'] ?? 'hsl(215 25% 15%)');
	const styled = hasMarkup(node.label)
		? richTextLines(node.label)
		: richTextLines(node.label).map((line) =>
				line.map((run) => ({ ...run, bold: node.data['fontBold'] === true, italic: node.data['fontItalic'] === true, underline: node.data['fontUnderline'] === true }))
			);
	const lines = wrapTextLines(styled, Math.max(size * TEXT_BOX_CHAR_WIDTH, node.width - TEXT_BOX_PADDING * 2), size);
	const lineHeight = size * TEXT_BOX_LINE_HEIGHT;
	const runs: PlacedRun[] = [];
	let top = Math.max(TEXT_BOX_MIN_TOP, (node.height - lines.length * lineHeight) / 2);
	for (const line of lines) {
		const parts = line.filter((run) => run.text);
		const total = parts.reduce((sum, run) => sum + run.text.length * size * TEXT_BOX_CHAR_WIDTH, 0);
		let x = Math.max(TEXT_BOX_PADDING, align === 'center' ? node.width / 2 - total / 2 : align === 'right' ? node.width - TEXT_BOX_PADDING - total : TEXT_BOX_PADDING);
		for (const run of parts) {
			runs.push({ ...run, x: node.x + x, y: node.y + top + size * TEXT_BOX_BASELINE });
			x += run.text.length * size * TEXT_BOX_CHAR_WIDTH;
		}
		top += lineHeight;
	}
	return { runs, size, color, align };
}

/** A colour with transparency, for a zone's tint under a solid border. */
export function withAlpha(color: string, alpha: number): string {
	const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
	if (!match) return color;
	return `rgba(${Number.parseInt(match[1] as string, 16)}, ${Number.parseInt(match[2] as string, 16)}, ${Number.parseInt(match[3] as string, 16)}, ${alpha})`;
}

const CORNER_STEPS = 6;

/** A closed outline with its corners rounded, as points, which Pixi's `roundShape` does on the canvas. */
export function roundedPolygonPoints(corners: { x: number; y: number }[], radius: number): { x: number; y: number }[] {
	const points: { x: number; y: number }[] = [];
	corners.forEach((corner, index) => {
		const before = corners[(index + corners.length - 1) % corners.length] as { x: number; y: number };
		const after = corners[(index + 1) % corners.length] as { x: number; y: number };
		const toBefore = Math.hypot(before.x - corner.x, before.y - corner.y);
		const toAfter = Math.hypot(after.x - corner.x, after.y - corner.y);
		if (toBefore < 1e-4 || toAfter < 1e-4) {
			points.push({ x: corner.x, y: corner.y });
			return;
		}
		const a = { x: (before.x - corner.x) / toBefore, y: (before.y - corner.y) / toBefore };
		const b = { x: (after.x - corner.x) / toAfter, y: (after.y - corner.y) / toAfter };
		const angle = Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y)));
		const cut = Math.min(radius / Math.tan(angle / 2), toBefore / 2, toAfter / 2);
		const start = { x: corner.x + a.x * cut, y: corner.y + a.y * cut };
		const end = { x: corner.x + b.x * cut, y: corner.y + b.y * cut };
		const round = cut * Math.tan(angle / 2);
		const middle = { x: a.x + b.x, y: a.y + b.y };
		const length = Math.hypot(middle.x, middle.y) || 1;
		const centre = { x: corner.x + (middle.x / length) * (round / Math.sin(angle / 2)), y: corner.y + (middle.y / length) * (round / Math.sin(angle / 2)) };
		const from = Math.atan2(start.y - centre.y, start.x - centre.x);
		const to = Math.atan2(end.y - centre.y, end.x - centre.x);
		const sweep = ((to - from + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
		points.push(start);
		for (let step = 1; step < CORNER_STEPS; step++) {
			const turn = from + (sweep * step) / CORNER_STEPS;
			points.push({ x: centre.x + round * Math.cos(turn), y: centre.y + round * Math.sin(turn) });
		}
		points.push(end);
	});
	return points;
}

const TRIANGLE_RADIUS = 4;

export function trianglePoints(x: number, y: number, width: number, height: number): { x: number; y: number }[] {
	return roundedPolygonPoints(
		[
			{ x: x + width / 2, y },
			{ x: x + width, y: y + height },
			{ x, y: y + height }
		],
		TRIANGLE_RADIUS
	);
}
