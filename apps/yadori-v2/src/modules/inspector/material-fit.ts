import type { TCore } from '@/environment/core';

export interface TFitInput {
	/** The port kinds at this connection's ends */
	kinds: string[];
	/** What the checks suggest, when they do. A material measured in the same unit is compared with it. */
	suggested: { value: number; unit: string | null } | null;
	/** How many conductors the connection has */
	conductors: number;
}

function measure(material: TCore.PartDefinition['material'], unit: string | null): number | null {
	for (const fact of Object.values(material?.facts ?? {})) {
		if (fact != null && typeof fact.value === 'number' && fact.unit === unit) {
			return fact.value;
		}
	}
	return null;
}

/**
 * How well a material suits a connection, lower is better: 0 is the smallest that meets the suggestion, then larger ones, then
 * ones that merely can carry it, then smaller than suggested, then what isn't said, and last what it can't carry. The rule
 * reads only what parts state, so it holds for any kind a pack brings.
 */
export function materialFit(definition: TCore.PartDefinition, input: TFitInput): number {
	const { material } = definition;
	const carries = material?.facts?.['carries']?.value;
	if (Array.isArray(carries) && input.kinds.some((kind) => !carries.includes(kind))) {
		return 1e9;
	}
	const cores = material?.facts?.['cores']?.value;
	if (typeof cores === 'number' && cores !== input.conductors) {
		return 1e8;
	}
	if (!Array.isArray(carries)) {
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
