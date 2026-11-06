import type { TCore } from '@/environment/core';

/** How a connection or roll is drawn. Every colour derives from pack data, so an unseen kind behaves the same. */
export interface TLineLook {
	color: string;
	tint: string;
	pattern: 'solid' | 'dash' | 'hollow' | 'multi';
	/** Conductor colours when a cable has several */
	stripes: string[];
}

const NEUTRAL: Record<string, string> = { dark: 'var(--kind-neutral-dark)', mid: 'var(--kind-neutral-mid)' };

function hueLook(hue: number): Pick<TLineLook, 'color' | 'tint'> {
	return { color: `oklch(var(--kind-line-l) var(--kind-line-c) ${hue})`, tint: `oklch(var(--kind-tint-l) var(--kind-tint-c) ${hue})` };
}

function look(hue: number | null | undefined, neutral: string | null | undefined): Pick<TLineLook, 'color' | 'tint'> {
	if (hue != null) {
		return hueLook(hue);
	}
	return { color: NEUTRAL[neutral ?? 'mid'] ?? NEUTRAL['mid'] ?? '', tint: 'var(--color-hover)' };
}

function patternOf(value: unknown): TLineLook['pattern'] {
	return value === 'dash' || value === 'hollow' || value === 'multi' ? value : 'solid';
}

/** The colour a kind gives this port, when its pack colours the kind by a fact on the port and the port states that fact */
function factColour(port: TCore.Port | null | undefined, kind: TCore.PortKind | undefined): TCore.KindColour | null {
	const looks = kind?.looksByFact;
	const value = looks != null ? port?.facts?.[looks.fact]?.value : null;
	return typeof value === 'string' ? (looks?.looks[value] ?? null) : null;
}

export function portLook(port: TCore.Port, kind: TCore.PortKind | undefined): Pick<TLineLook, 'color' | 'tint'> {
	const colour = factColour(port, kind);
	return colour != null ? look(colour.hue, colour.neutral) : look(kind?.hue, kind?.neutral);
}

/** `inherited` is the value of the kind's fact that the core worked out for the connection, for a port that doesn't state one */
export function kindLook(port: TCore.Port | null | undefined, kind: TCore.PortKind | undefined, inherited: string | null = null): TLineLook {
	const colour = factColour(port, kind) ?? (inherited != null ? (kind?.looksByFact?.looks[inherited] ?? null) : null);
	const base = colour != null ? look(colour.hue, colour.neutral) : look(kind?.hue, kind?.neutral);
	return { ...base, pattern: patternOf(kind?.pattern), stripes: [] };
}

function factNumber(material: TCore.Material, name: string): number | null {
	const value = material.facts?.[name]?.value;
	return typeof value === 'number' ? value : null;
}

function factText(material: TCore.Material, name: string): string | null {
	const value = material.facts?.[name]?.value;
	return typeof value === 'string' ? value : null;
}

/**
 * A material names its own colour with the facts `hue` or `neutral`. With neither, it takes the look of the first port kind
 * it carries that has one, and otherwise the look of what it joins.
 */
export function materialLook(definition: TCore.PartDefinition | null, fallback: TLineLook | null, kinds: Map<string, TCore.PortKind>): TLineLook {
	const material = definition?.material;
	const plain: TLineLook = fallback ?? { ...look(null, 'mid'), pattern: 'solid', stripes: [] };
	if (material == null) {
		return plain;
	}
	const hue = factNumber(material, 'hue');
	const neutral = factText(material, 'neutral');
	const hues = material.facts?.['hues']?.value;
	const stripes = Array.isArray(hues) ? hues.filter((one): one is number => typeof one === 'number').map((one) => hueLook(one).color) : [];
	const pattern = factText(material, 'pattern');
	if (hue != null || neutral != null) {
		return { ...look(hue, neutral), pattern: patternOf(pattern), stripes };
	}
	const carried = (materialPortKinds(definition) ?? []).map((id) => kinds.get(id)).find((kind) => kind?.hue != null || kind?.neutral != null);
	const base = fallback ?? (carried != null ? kindLook(null, carried) : plain);
	return { ...base, pattern: pattern != null ? patternOf(pattern) : carried != null ? patternOf(carried.pattern) : base.pattern, stripes };
}

/** The real outer width of a material in millimetres, when the pack gives it */
export function materialWidth(definition: TCore.PartDefinition | null): number | null {
	return definition?.material != null ? factNumber(definition.material, 'outerDiameter') : null;
}

/** Which port kinds a material can draw between, from its `carries` fact. Any kind when the pack doesn't say. */
export function materialPortKinds(definition: TCore.PartDefinition | null): string[] | null {
	const value = definition?.material?.facts?.['carries']?.value;
	return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : null;
}

/**
 * What tells one material from its neighbours in a few characters: its name from the first word that starts with a digit,
 * such as `2/0 AWG` or `25 mm²`, up to a comma. A name with no number is its own short name.
 */
export function shortMaterialName(name: string): string {
	const words = name.split(',')[0]?.split(/\s+/) ?? [];
	const start = words.findIndex((word) => /^\d/.test(word));
	const text = start >= 0 ? words.slice(start, start + 2).join(' ') : name;
	return text.replace(/mm2\b/, 'mm²');
}
