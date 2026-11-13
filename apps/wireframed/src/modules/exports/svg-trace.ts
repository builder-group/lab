import type { Point } from '@/modules/diagram/types';
import {
	applyMatrix,
	ellipsePoints,
	IDENTITY,
	multiply,
	roundedRectPoints,
	rotation,
	scaling,
	translation,
	type Matrix,
	type SceneItem,
	type Subpath
} from './scene';

// Turns a catalogue shape into vector primitives for CAD. The files are simple and machine
// written: rect, circle, ellipse, line, polygon, path and text, in nested groups.

const CURVE_STEPS = 12;
const TOKEN = /<\/?([a-zA-Z][\w:-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
const ATTRIBUTE = /([\w:-]+)="([^"]*)"/g;

function parseTransform(value: string | undefined): Matrix {
	if (!value) return IDENTITY;
	let matrix = IDENTITY;
	for (const [, name, args] of value.matchAll(/(\w+)\(([^)]*)\)/g)) {
		const n = (args as string).split(/[\s,]+/).filter(Boolean).map(Number);
		const [a = 0, b, c, d, e, f] = n;
		let step: Matrix = IDENTITY;
		if (name === 'translate') step = translation(a, b ?? 0);
		else if (name === 'scale') step = scaling(a, b ?? a);
		else if (name === 'matrix') step = [a, b ?? 0, c ?? 0, d ?? 1, e ?? 0, f ?? 0];
		else if (name === 'rotate') {
			step = rotation(a);
			if (b !== undefined && c !== undefined) step = multiply(multiply(translation(b, c), step), translation(-b, -c));
		}
		matrix = multiply(matrix, step);
	}
	return matrix;
}

function arcPoints(from: Point, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, to: Point): Point[] {
	if (rx === 0 || ry === 0) return [to];
	const phi = (turn * Math.PI) / 180;
	const cos = Math.cos(phi);
	const sin = Math.sin(phi);
	const dx = (from.x - to.x) / 2;
	const dy = (from.y - to.y) / 2;
	const x1 = cos * dx + sin * dy;
	const y1 = -sin * dx + cos * dy;
	let rxAbs = Math.abs(rx);
	let ryAbs = Math.abs(ry);
	const lambda = (x1 * x1) / (rxAbs * rxAbs) + (y1 * y1) / (ryAbs * ryAbs);
	if (lambda > 1) {
		rxAbs *= Math.sqrt(lambda);
		ryAbs *= Math.sqrt(lambda);
	}
	const top = rxAbs * rxAbs * ryAbs * ryAbs - rxAbs * rxAbs * y1 * y1 - ryAbs * ryAbs * x1 * x1;
	const under = rxAbs * rxAbs * y1 * y1 + ryAbs * ryAbs * x1 * x1;
	const factor = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, top / (under || 1)));
	const cxp = (factor * rxAbs * y1) / ryAbs;
	const cyp = (-factor * ryAbs * x1) / rxAbs;
	const cx = cos * cxp - sin * cyp + (from.x + to.x) / 2;
	const cy = sin * cxp + cos * cyp + (from.y + to.y) / 2;
	const start = Math.atan2((y1 - cyp) / ryAbs, (x1 - cxp) / rxAbs);
	let delta = Math.atan2((-y1 - cyp) / ryAbs, (-x1 - cxp) / rxAbs) - start;
	if (sweep && delta < 0) delta += Math.PI * 2;
	if (!sweep && delta > 0) delta -= Math.PI * 2;
	const steps = Math.max(4, Math.ceil(Math.abs(delta) / (Math.PI / 12)));
	return Array.from({ length: steps }, (_, index) => {
		const angle = start + (delta * (index + 1)) / steps;
		const x = rxAbs * Math.cos(angle);
		const y = ryAbs * Math.sin(angle);
		return { x: cos * x - sin * y + cx, y: sin * x + cos * y + cy };
	});
}

/** Flattens SVG path data into polylines. */
export function flattenPathData(data: string): Subpath[] {
	const tokens = data.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
	const subpaths: Subpath[] = [];
	let current: Point[] = [];
	let at: Point = { x: 0, y: 0 };
	let start: Point = at;
	let lastControl: Point | null = null;
	let command = '';
	let index = 0;
	const next = (): number => Number(tokens[index++]);
	const finish = (closed: boolean): void => {
		if (current.length > 1) subpaths.push({ points: current, closed });
		current = [];
	};
	while (index < tokens.length) {
		if (/^[a-zA-Z]$/.test(tokens[index] as string)) command = tokens[index++] as string;
		const relative = command === command.toLowerCase();
		const base = relative ? at : { x: 0, y: 0 };
		switch (command.toUpperCase()) {
			case 'M': {
				finish(false);
				at = { x: base.x + next(), y: base.y + next() };
				start = at;
				current = [at];
				command = relative ? 'l' : 'L';
				lastControl = null;
				break;
			}
			case 'L':
				at = { x: base.x + next(), y: base.y + next() };
				current.push(at);
				lastControl = null;
				break;
			case 'H':
				at = { x: base.x + next(), y: at.y };
				current.push(at);
				lastControl = null;
				break;
			case 'V':
				at = { x: at.x, y: base.y + next() };
				current.push(at);
				lastControl = null;
				break;
			case 'C':
			case 'S': {
				const isSmooth = command.toUpperCase() === 'S';
				const first: Point = isSmooth
					? lastControl
						? { x: 2 * at.x - lastControl.x, y: 2 * at.y - lastControl.y }
						: at
					: { x: base.x + next(), y: base.y + next() };
				const second = { x: base.x + next(), y: base.y + next() };
				const end = { x: base.x + next(), y: base.y + next() };
				for (let step = 1; step <= CURVE_STEPS; step++) {
					const t = step / CURVE_STEPS;
					const u = 1 - t;
					current.push({
						x: u * u * u * at.x + 3 * u * u * t * first.x + 3 * u * t * t * second.x + t * t * t * end.x,
						y: u * u * u * at.y + 3 * u * u * t * first.y + 3 * u * t * t * second.y + t * t * t * end.y
					});
				}
				lastControl = second;
				at = end;
				break;
			}
			case 'Q':
			case 'T': {
				const isSmooth = command.toUpperCase() === 'T';
				const control: Point = isSmooth
					? lastControl
						? { x: 2 * at.x - lastControl.x, y: 2 * at.y - lastControl.y }
						: at
					: { x: base.x + next(), y: base.y + next() };
				const end = { x: base.x + next(), y: base.y + next() };
				for (let step = 1; step <= CURVE_STEPS; step++) {
					const t = step / CURVE_STEPS;
					const u = 1 - t;
					current.push({
						x: u * u * at.x + 2 * u * t * control.x + t * t * end.x,
						y: u * u * at.y + 2 * u * t * control.y + t * t * end.y
					});
				}
				lastControl = control;
				at = end;
				break;
			}
			case 'A': {
				const rx = next();
				const ry = next();
				const turn = next();
				const large = next() !== 0;
				const sweep = next() !== 0;
				const end = { x: base.x + next(), y: base.y + next() };
				current.push(...arcPoints(at, rx, ry, turn, large, sweep, end));
				at = end;
				lastControl = null;
				break;
			}
			case 'Z':
				finish(true);
				at = start;
				current = [at];
				lastControl = null;
				break;
			default:
				// Unknown command: the file isn't one this tracer can read, so stop here.
				index = tokens.length;
		}
	}
	finish(false);
	return subpaths;
}

function parseSvg(source: string, visit: (tag: string, attributes: Record<string, string>, text: string, matrix: Matrix) => void): void {
	const groups: { matrix: Matrix }[] = [{ matrix: IDENTITY }];
	let skip = 0;
	let pendingText: { attributes: Record<string, string>; matrix: Matrix } | null = null;
	for (const match of source.matchAll(TOKEN)) {
		const [whole, tag, attributeText, selfClosed, text] = match;
		if (text !== undefined) {
			if (pendingText && !skip) visit('text', pendingText.attributes, text.trim(), pendingText.matrix);
			pendingText = null;
			continue;
		}
		const isClosing = whole.startsWith('</');
		if (tag === 'defs' || tag === 'clipPath') {
			if (isClosing) skip -= 1;
			else if (!selfClosed) skip += 1;
			continue;
		}
		if (skip) continue;
		if (tag === 'g' || tag === 'svg') {
			if (isClosing) {
				groups.pop();
				continue;
			}
			const attributes: Record<string, string> = {};
			for (const [, name, value] of (attributeText ?? '').matchAll(ATTRIBUTE)) attributes[name as string] = value as string;
			const parent = (groups[groups.length - 1] as { matrix: Matrix }).matrix;
			if (!selfClosed) groups.push({ matrix: tag === 'g' ? multiply(parent, parseTransform(attributes['transform'])) : parent });
			continue;
		}
		if (isClosing) continue;
		const attributes: Record<string, string> = {};
		for (const [, name, value] of (attributeText ?? '').matchAll(ATTRIBUTE)) attributes[name as string] = value as string;
		const parent = (groups[groups.length - 1] as { matrix: Matrix }).matrix;
		const matrix = multiply(parent, parseTransform(attributes['transform']));
		if (tag === 'text' && !selfClosed) pendingText = { attributes, matrix };
		else if (tag) visit(tag, attributes, '', matrix);
	}
}

const attr = (attributes: Record<string, string>, name: string): number => Number.parseFloat(attributes[name] ?? '0') || 0;

function viewBoxOf(source: string): { x: number; y: number; width: number; height: number } {
	const parts = /viewBox="([^"]*)"/.exec(source)?.[1]?.split(/[\s,]+/).map(Number);
	if (parts?.length === 4) return { x: parts[0] as number, y: parts[1] as number, width: parts[2] as number, height: parts[3] as number };
	const width = Number.parseFloat(/\bwidth="([^"]*)"/.exec(source)?.[1] ?? '100');
	const height = Number.parseFloat(/\bheight="([^"]*)"/.exec(source)?.[1] ?? '100');
	return { x: 0, y: 0, width, height };
}

/** The shape's outlines, stretched to fill a box as the drawn image is. */
export function traceShape(source: string, box: { x: number; y: number; width: number; height: number }, layer: string, outer?: Matrix): SceneItem[] {
	const view = viewBoxOf(source);
	const fit = multiply(
		translation(box.x, box.y),
		multiply(scaling(box.width / (view.width || 1), box.height / (view.height || 1)), translation(-view.x, -view.y))
	);
	const place = outer ? multiply(outer, fit) : fit;
	const items: SceneItem[] = [];
	const color = (attributes: Record<string, string>): string => {
		const stroke = attributes['stroke'];
		if (stroke && stroke !== 'none') return stroke;
		const fill = attributes['fill'];
		return fill && fill !== 'none' && !fill.startsWith('url') ? fill : '#000000';
	};
	const addPolygons = (subpaths: Subpath[], matrix: Matrix, attributes: Record<string, string>): void => {
		const whole = multiply(place, matrix);
		items.push({
			kind: 'path',
			layer,
			subpaths: subpaths.map(({ points, closed }) => ({ closed, points: points.map((point) => applyMatrix(whole, point)) })),
			stroke: { color: color(attributes), width: 0 }
		});
	};
	parseSvg(source, (tag, attributes, text, matrix) => {
		switch (tag) {
			case 'rect':
				addPolygons(
					[{ points: roundedRectPoints(attr(attributes, 'x'), attr(attributes, 'y'), attr(attributes, 'width'), attr(attributes, 'height'), attr(attributes, 'rx')), closed: true }],
					matrix,
					attributes
				);
				break;
			case 'circle':
				addPolygons([{ points: ellipsePoints(attr(attributes, 'cx'), attr(attributes, 'cy'), attr(attributes, 'r'), attr(attributes, 'r'), 24), closed: true }], matrix, attributes);
				break;
			case 'ellipse':
				addPolygons([{ points: ellipsePoints(attr(attributes, 'cx'), attr(attributes, 'cy'), attr(attributes, 'rx'), attr(attributes, 'ry'), 32), closed: true }], matrix, attributes);
				break;
			case 'line':
				addPolygons(
					[
						{
							points: [
								{ x: attr(attributes, 'x1'), y: attr(attributes, 'y1') },
								{ x: attr(attributes, 'x2'), y: attr(attributes, 'y2') }
							],
							closed: false
						}
					],
					matrix,
					attributes
				);
				break;
			case 'polygon':
			case 'polyline': {
				const numbers = (attributes['points'] ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
				const points: Point[] = [];
				for (let index = 0; index + 1 < numbers.length; index += 2) points.push({ x: numbers[index] as number, y: numbers[index + 1] as number });
				if (points.length > 1) addPolygons([{ points, closed: tag === 'polygon' }], matrix, attributes);
				break;
			}
			case 'path':
				addPolygons(flattenPathData(attributes['d'] ?? ''), matrix, attributes);
				break;
			case 'text':
				if (text) {
					const whole = multiply(place, matrix);
					const anchor = attributes['text-anchor'];
					const height = Math.hypot(whole[2], whole[3]);
					items.push({
						kind: 'text',
						layer,
						x: attr(attributes, 'x'),
						y: attr(attributes, 'y'),
						text,
						size: attr(attributes, 'font-size') || 10,
						anchor: anchor === 'middle' || anchor === 'end' ? anchor : 'start',
						color: color(attributes),
						transform: height > 0 ? whole : place
					});
				}
				break;
			default:
				break;
		}
	});
	return items;
}

