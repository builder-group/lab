import { getDiagramDefaults, resolvePortColour, type CableStyles, type DiagramDefaults } from '@/modules/settings/store';
import data from './wire-style-data.json';
import type { Point } from './types';

// How a cable is drawn beyond its colour: a solar cable's tracer, IEC earth's green and yellow,
// and bands. Canvas and exports share these layers.

const KIND_RANK = new Map(data.rank.map((kind, index) => [kind, index]));
const PORT_KIND = data.portKind as Record<string, string | null>;
const TWO_TONE = data.twoTone as Record<string, Record<string, { body: string; edge: string }>>;
const CHASSIS_IDS = new Set(data.chassisIds);
const CABLE_KINDS = new Set(data.kinds);

const isPv = (kind: string | null | undefined): boolean => kind === 'PV+' || kind === 'PV-';
/** Solar cables take the colours of the DC conductors they follow. */
export const colourKindOf = (kind: string): string => (kind === 'PV+' ? 'DC+' : kind === 'PV-' ? 'DC-' : kind);

/** A chassis or earth point, whose ground port means something different. */
export const isChassisPart = (componentId: string): boolean => CHASSIS_IDS.has(componentId);

export type CableMode = 'solid' | 'tracer' | 'striped';

const HEX = /^#[0-9a-f]{6}$/i;
const readHex = (table: Record<string, string> | undefined, kind: string | null | undefined): string | undefined => {
	const value = kind ? table?.[kind] : undefined;
	return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : undefined;
};

export const cableBands = (kind: string | null | undefined, styles: CableStyles | undefined): string | undefined => readHex(styles?.bands, kind);
export const cableTracerColour = (kind: string | null | undefined, styles: CableStyles | undefined): string | undefined => readHex(styles?.tracerColors, kind);
export const hasTracer = (kind: string | null | undefined, styles: CableStyles | undefined): boolean => (kind ? (styles?.tracers?.[kind] ?? isPv(kind)) : false);

export function cableMode(kind: string, styles: CableStyles | undefined): CableMode {
	if (cableBands(kind, styles)) return 'striped';
	return hasTracer(kind, styles) ? 'tracer' : 'solid';
}

/** The second colour in force: the bands', or a tracer's chosen one. Undefined means automatic. */
export function cableSecondColour(kind: string, styles: CableStyles | undefined): string | undefined {
	const mode = cableMode(kind, styles);
	return mode === 'striped' ? cableBands(kind, styles) : mode === 'tracer' ? cableTracerColour(kind, styles) : undefined;
}

function withColour(styles: CableStyles, table: 'bands' | 'tracerColors', kind: string, colour: string | null | undefined): CableStyles {
	const entries: Record<string, string> = { ...styles[table] };
	if (colour && HEX.test(colour)) entries[kind] = colour.toLowerCase();
	else delete entries[kind];
	const { [table]: _old, ...rest } = styles;
	return Object.keys(entries).length > 0 ? { ...rest, [table]: entries } : rest;
}

function withTracer(styles: CableStyles, kind: string, isOn: boolean): CableStyles {
	const tracers: Record<string, boolean> = { ...styles.tracers };
	if (isOn === isPv(kind)) delete tracers[kind];
	else tracers[kind] = isOn;
	const { tracers: _old, ...rest } = styles;
	return Object.keys(tracers).length > 0 ? { ...rest, tracers } : rest;
}

/** Choosing a mode in the picker. Striped needs its colour; a tracer's colour is optional. */
export function setCableMode(styles: CableStyles, kind: string, mode: CableMode, colour?: string): CableStyles {
	if (mode === 'striped') return !colour || !HEX.test(colour) ? { ...styles } : withColour(styles, 'bands', kind, colour);
	const next = withTracer(withColour(styles, 'bands', kind, null), kind, mode === 'tracer');
	return mode === 'tracer' && colour !== undefined ? withColour(next, 'tracerColors', kind, colour) : next;
}

/** Back to the standard's look for this conductor. */
export function clearCableStyle(styles: CableStyles, kind: string): CableStyles {
	const next = withColour(withColour(styles, 'bands', kind, null), 'tracerColors', kind, null);
	const tracers = { ...next.tracers };
	delete tracers[kind];
	const { tracers: _old, ...rest } = next;
	return Object.keys(tracers).length > 0 ? { ...rest, tracers } : rest;
}

interface PortLike {
	type: string;
	custom?: unknown;
	role?: unknown;
}

const portKindOf = (port: PortLike | undefined | null): string | undefined => {
	if (!port || port.custom != null) return undefined;
	const kind = PORT_KIND[port.type];
	if (kind !== undefined) return kind ?? undefined;
	return CABLE_KINDS.has(port.type) ? port.type : undefined;
};

const earlierKind = (a: string, b: string): string => ((KIND_RANK.get(b) ?? 999) < (KIND_RANK.get(a) ?? 999) ? b : a);

/** What a cable carries, from what it joins. A chassis point takes the negative it bonds. */
export function cableKind(
	wireType: string | undefined,
	source: PortLike | undefined,
	target: PortLike | undefined,
	sourceComponentId?: string,
	targetComponentId?: string
): string | undefined {
	if (wireType && source?.custom == null && target?.custom == null && CABLE_KINDS.has(wireType) && wireType !== 'OPEN') {
		const ends = [portKindOf(source), portKindOf(target)];
		if (ends.every((end) => !end) || ends.includes(wireType)) return wireType;
	}
	if (source?.custom != null || target?.custom != null) return undefined;
	const sourceKind = portKindOf(source);
	const targetKind = portKindOf(target);
	const kind = sourceKind && targetKind ? (sourceKind === targetKind ? sourceKind : earlierKind(sourceKind, targetKind)) : (sourceKind ?? targetKind);
	if (kind === 'EARTH') {
		const bonds = (port: PortLike | undefined, id: string | undefined, other: PortLike | undefined) => port?.type === 'GND' && portKindOf(other) === 'DC-' && other?.role !== 'bus' && !!id && CHASSIS_IDS.has(id);
		if (bonds(source, sourceComponentId, target) || bonds(target, targetComponentId, source)) return 'DC-';
	}
	return kind === 'PV+' && ((source?.type === 'PV+' && target?.type === 'PV-') || (source?.type === 'PV-' && target?.type === 'PV+')) ? 'PV-' : kind;
}

export interface CableLook {
	color: string;
	tracer: boolean;
	tracerColor?: string;
	bands?: string;
	stripe?: string;
	edge?: string;
	fade: number;
}

const FALLBACK_LOOK_COLOUR = 'hsl(215 15% 45%)';
const GROUND_FADE = 0.3;
const EARTH_GROUND_FADE = 0.4;

/** How a cable looks, with the wire's kind and raw port types already worked out. */
export function cableLook(kind: string | undefined, sourceType: string | undefined, targetType: string | undefined, defaults: DiagramDefaults = getDiagramDefaults()): CableLook {
	const styles = defaults.cableStyles;
	const base = kind ? resolvePortColour(kind, defaults) : FALLBACK_LOOK_COLOUR;
	const colourKind = kind ? colourKindOf(kind) : undefined;
	const twoTone = colourKind && !defaults.portColorOverrides[colourKind] ? TWO_TONE[defaults.wireColorStandard]?.[colourKind] : undefined;
	const bands = twoTone ? undefined : cableBands(kind, styles);
	const tracer = !twoTone && !bands && hasTracer(kind, styles);
	const isGround = sourceType === 'GND' || targetType === 'GND';
	const tracerColor = tracer ? cableTracerColour(kind, styles) : undefined;
	return {
		color: twoTone?.body ?? base,
		tracer,
		...(tracerColor ? { tracerColor } : {}),
		...(bands ? { bands } : {}),
		...(twoTone ? { stripe: base } : {}),
		...(twoTone ? { edge: twoTone.edge } : bands ? { edge: base } : {}),
		fade: isGround ? (kind === 'EARTH' && !twoTone ? EARTH_GROUND_FADE : GROUND_FADE) : 0
	};
}

// Colour sums -------------------------------------------------------------------------------------

function hslToRgb(hue: number, saturation: number, lightness: number): number {
	const s = saturation / 100;
	const l = lightness / 100;
	const channel = (n: number) => {
		const k = (n + hue / 30) % 12;
		const a = s * Math.min(l, 1 - l);
		return Math.round((l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)))) * 255);
	};
	return (channel(0) << 16) | (channel(8) << 8) | channel(4);
}

const toHex = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;

/** A colour as a number, for the two sums below. Null when it isn't one we can read. */
export function colourNumber(colour: string): number | null {
	const hex = /^#([0-9a-f]{6})$/i.exec(colour);
	if (hex?.[1]) return parseInt(hex[1], 16);
	const hsl = /^hsl\(\s*([\d.]+)[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(colour);
	if (hsl) return hslToRgb(Number(hsl[1]), Number(hsl[2]), Number(hsl[3]));
	return null;
}

const toLinear = (channel: number): number => {
	const value = channel / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (value: number): number => {
	const encoded = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
	return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
};

/** The automatic tracer: a lighter shade of the cable, worked out in Oklab. */
export function autoTracerColour(colour: string): string {
	const value = colourNumber(colour);
	if (value === null) return 'hsl(0 0% 85%)';
	const r = toLinear((value >> 16) & 255);
	const g = toLinear((value >> 8) & 255);
	const b = toLinear(value & 255);
	const lmsL = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const lmsM = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const lmsS = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const lightness = 0.2104542553 * lmsL + 0.793617785 * lmsM - 0.0040720468 * lmsS;
	const a = 1.9779984951 * lmsL - 2.428592205 * lmsM + 0.4505937099 * lmsS;
	const bb = 0.0259040371 * lmsL + 0.7827717662 * lmsM - 0.808675766 * lmsS;
	const bright = Math.min(1, Math.max(0, (lightness - 0.7) / 0.2));
	const nextLightness = lightness + (1 - lightness) * (0.7 + 0.25 * bright);
	const chroma = 0.4 * (1 - 0.6 * bright);
	const aa = a * chroma;
	const ab = bb * chroma;
	const outL = (nextLightness + 0.3963377774 * aa + 0.2158037573 * ab) ** 3;
	const outM = (nextLightness - 0.1055613458 * aa - 0.0638541728 * ab) ** 3;
	const outS = (nextLightness - 0.0894841775 * aa - 1.291485548 * ab) ** 3;
	const red = fromLinear(4.0767416621 * outL - 3.3077115913 * outM + 0.2309699292 * outS);
	const green = fromLinear(-1.2684380046 * outL + 2.6097574011 * outM - 0.3413193965 * outS);
	const blue = fromLinear(-0.0041960863 * outL - 0.7034186147 * outM + 1.707614701 * outS);
	return toHex((red << 16) | (green << 8) | blue);
}

/** Blends towards white. */
export function fadeColour(colour: string, fade: number): string {
	if (fade <= 0) return colour;
	const value = colourNumber(colour);
	if (value === null) return colour;
	const mix = (channel: number) => Math.round(channel + (255 - channel) * fade);
	return toHex((mix((value >> 16) & 255) << 16) | (mix((value >> 8) & 255) << 8) | mix(value & 255));
}

// Widths, as the canvas and exports use them ---------------------------------------------------------

const EDGE_EXTRA = 2 * 0.6;
const tracerWidth = (width: number): number => Math.max(0.9, width * 0.36);
const stripeWidth = (width: number): number => Math.max(0.9, width * 0.55);
export const bandLength = (width: number): number => Math.max(3, width * 1.6);

export interface CableLayer {
	color: string;
	width: number;
	/** Bands: on for one length, off for the next, starting off. */
	band?: number;
}

/** What to stroke on top of the cable's path, bottom layer first. */
export function cableLayers(look: CableLook, bodyColour: string, width: number): CableLayer[] {
	const layers: CableLayer[] = [];
	if (look.edge) layers.push({ color: look.edge, width: width + EDGE_EXTRA });
	layers.push({ color: fadeColour(bodyColour, look.fade), width });
	if (look.tracer) layers.push({ color: fadeColour(look.tracerColor ?? autoTracerColour(bodyColour), look.fade), width: tracerWidth(width) });
	if (look.bands) layers.push({ color: fadeColour(look.bands, look.fade), width, band: bandLength(width) });
	if (look.stripe) layers.push({ color: fadeColour(look.stripe, look.fade), width: stripeWidth(width) });
	return layers;
}

const MARK_WIDTH_SHARE = 0.2;

/** The tracer or band mark across a port dot. Nothing for a two-tone conductor. */
export function portMark(
	portType: string,
	isCustom: boolean,
	side: string | undefined,
	x: number,
	y: number,
	radius: number,
	strokeWidth: number,
	defaultsOverride?: DiagramDefaults
): { x1: number; y1: number; x2: number; y2: number; width: number; color?: string } | null {
	const defaults = defaultsOverride ?? getDiagramDefaults();
	const kind = isCustom ? undefined : (PORT_KIND[portType] ?? (CABLE_KINDS.has(portType) ? portType : undefined));
	if (kind) {
		const colourKind = colourKindOf(kind);
		if (!defaults.portColorOverrides[colourKind] && TWO_TONE[defaults.wireColorStandard]?.[colourKind]) return null;
	}
	const lookup = kind ?? 'OPEN';
	const styles = defaults.cableStyles;
	const isEnd = side === 'top' || side === 'bottom';
	const line = (vertical: boolean) => {
		const width = 2 * radius * MARK_WIDTH_SHARE;
		const inner = radius - strokeWidth / 2;
		const reach = Math.sqrt(Math.max(0, inner * inner - (width / 2) ** 2));
		return vertical ? { x1: x, y1: y - reach, x2: x, y2: y + reach, width } : { x1: x - reach, y1: y, x2: x + reach, y2: y, width };
	};
	const bands = cableBands(lookup, styles);
	if (bands) return { ...line(!isEnd), color: bands };
	if (!hasTracer(lookup, styles)) return null;
	const tracerColor = cableTracerColour(lookup, styles);
	return tracerColor ? { ...line(isEnd), color: tracerColor } : line(isEnd);
}

const END_TOLERANCE = 1e-7;

/** The stretches of a path a band covers. Spacing carries on round corners. */
export function bandSpans(points: Point[], length: number): Point[][] {
	if (points.length < 2 || !(length > 0)) return [];
	const spans: Point[][] = [];
	let open: Point[] | null = null;
	let walked = 0;
	for (let index = 0; index < points.length - 1; index += 1) {
		const from = points[index] as Point;
		const to = points[index + 1] as Point;
		const span = Math.hypot(to.x - from.x, to.y - from.y);
		if (span === 0) continue;
		const at = (distance: number): Point => ({ x: from.x + ((to.x - from.x) * (distance - walked)) / span, y: from.y + ((to.y - from.y) * (distance - walked)) / span });
		let position = walked;
		const end = walked + span;
		while (end - position > END_TOLERANCE) {
			const step = Math.floor((position + END_TOLERANCE) / length);
			const next = Math.min(end, (step + 1) * length);
			if (step % 2 === 1) {
				if (!open) {
					open = [at(position)];
					spans.push(open);
				}
				open.push(at(next));
			} else {
				open = null;
			}
			position = next;
		}
		walked = end;
	}
	return spans.filter((stretch) => stretch.length >= 2);
}
