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
	return { color: `oklch(0.56 0.15 ${hue})`, tint: `oklch(0.955 0.025 ${hue})` };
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

/** A port's polarity is a fact when its kind has no single colour. Known polarity shows as red or black, as on the real thing. */
const POLARITY_LOOK: Record<string, { hue: number | null; neutral: string | null }> = {
	positive: { hue: 28, neutral: null },
	line: { hue: 55, neutral: null },
	negative: { hue: null, neutral: 'dark' },
	neutral: { hue: 235, neutral: null },
	earth: { hue: 125, neutral: null }
};

function polarityOf(port: TCore.Port | null | undefined): { hue: number | null; neutral: string | null } | null {
	const polarity = port?.facts?.['polarity']?.value;
	return typeof polarity === 'string' ? (POLARITY_LOOK[polarity] ?? null) : null;
}

export function portLook(port: TCore.Port, kind: TCore.PortKind | undefined): Pick<TLineLook, 'color' | 'tint'> {
	const polarity = polarityOf(port);
	if (polarity != null) {
		return look(polarity.hue, polarity.neutral);
	}
	return look(kind?.hue, kind?.neutral);
}

export function kindLook(port: TCore.Port | null | undefined, kind: TCore.PortKind | undefined): TLineLook {
	const polarity = kind?.hue == null && kind?.neutral == null ? polarityOf(port) : null;
	const base = polarity != null ? look(polarity.hue, polarity.neutral) : look(kind?.hue, kind?.neutral);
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
