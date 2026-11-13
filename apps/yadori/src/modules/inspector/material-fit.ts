import type { TCore } from '@/environment/core';
import { materialCarries } from '@/modules/project/material-carries';

export interface TFitInput {
	/** The port kinds at this connection's ends */
	kinds: string[];
	/** What the checks suggest, when they do. A material measured in the same unit is compared with it. */
	suggested: { value: number; unit: string | null } | null;
	/** How many conductors the connection has */
	conductors: number;
}

/**
 * The kinds at this connection's ends a material doesn't carry. They aren't offered as a choice, and the command refuses them
 * too, whoever asks.
 */
export function kindsRefused(definition: TCore.PartDefinition, input: TFitInput): string[] {
	const carries = materialCarries(definition);
	return carries != null ? input.kinds.filter((kind) => !carries.includes(kind)) : [];
}

function measure(material: TCore.PartDefinition['material'], unit: string | null): number | null {
	for (const fact of Object.values(material?.facts ?? {})) {
		if (fact != null && typeof fact.value === 'number' && fact.unit === unit) {
			return fact.value;
		}
	}
	return null;
}

/** Under what the checks ask for, by the score below */
export function isTooSmall(fit: number): boolean {
	return fit >= 1e6 && fit < 1e7;
}

/**
 * How well a material suits a connection, lower is better: 0 is the smallest that meets the suggestion, then larger ones, then
 * ones that merely can carry it, then smaller than suggested, then what isn't said, and last what it can't carry. The rule
 * reads only what parts state, so it holds for any kind a pack brings.
 */
export function materialFit(definition: TCore.PartDefinition, input: TFitInput, kinds: Record<string, TCore.MaterialKind> = {}): number {
	const { material } = definition;
	const carries = materialCarries(definition);
	if (kindsRefused(definition, input).length > 0) {
		return 1e9;
	}
	const conductorsFact = material != null ? kinds[material.kind]?.conductorsFact : null;
	const holds = conductorsFact != null ? material?.facts?.[conductorsFact]?.value : null;
	if (typeof holds === 'number' && holds !== input.conductors) {
		return 1e8;
	}
	if (carries == null) {
		return 1e7;
	}
	if (input.suggested == null) {
		return 1e5;
	}
	const size = measure(material, input.suggested.unit);
	if (size == null) {
		return 1e5;
	}
	return size >= input.suggested.value ? size - input.suggested.value : 1e6 + (input.suggested.value - size);
}
