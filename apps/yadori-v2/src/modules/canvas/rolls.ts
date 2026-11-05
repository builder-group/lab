import type { TCore } from '@/environment/core';
import { materialLook, type TLineLook } from './looks';

/** One roll you can pick up: the undecided one, or a material on the parts list */
export interface TRoll {
	materialId: string | null;
	name: string;
	definition: TCore.PartDefinition | null;
	look: TLineLook;
	/** The length a fresh roll comes in, in metres. Null when it is cut to any length, or undecided. */
	freshLength: number | null;
	/** What's left on the roll the next connection would come from */
	left: number | null;
	/** Metres drawn so far, for a material cut to any length */
	used: number;
	rollCount: number;
	isEstimate: boolean;
}

/** The undecided roll has no colour of its own */
const UNDECIDED_LOOK: TLineLook = { color: 'var(--kind-neutral-mid)', tint: 'var(--color-hover)', pattern: 'solid', stripes: [] };

export function rollsOf(project: TCore.Project, analysis: TCore.Analysis | null, kinds: Map<string, TCore.PortKind>): TRoll[] {
	const rolls: TRoll[] = [{ materialId: null, name: 'Undecided', definition: null, look: UNDECIDED_LOOK, freshLength: null, left: null, used: 0, rollCount: 0, isEstimate: false }];
	for (const [materialId, part] of Object.entries(project.parts)) {
		if (part.definition.material == null) {
			continue;
		}
		const lengths = part.definition.material.rollLengths ?? [];
		const freshLength = lengths.length > 0 ? Math.max(...lengths) : null;
		const plan = analysis?.materials.rollPlans.find((one) => one.materialId === materialId);
		const planned = plan?.rolls ?? [];
		const bestLeftover = planned.length > 0 ? Math.max(...planned.map((roll) => roll.leftover)) : freshLength;
		rolls.push({
			materialId,
			name: part.definition.name,
			definition: part.definition,
			look: materialLook(part.definition, null, kinds),
			freshLength,
			left: freshLength != null ? bestLeftover : null,
			used: analysis?.materials.lines.find((line) => line.partId === materialId)?.quantity ?? 0,
			rollCount: Math.max(planned.length, 1),
			isEstimate: plan?.isEstimate ?? false
		});
	}
	return rolls;
}

export interface TRollOut {
	/** Metres left, after what's being drawn */
	left: number | null;
	/** The drawing no longer fits on this roll, and one connection can't be joined from leftovers */
	opensNewRoll: boolean;
	/** Longer than any roll sold */
	isTooLong: boolean;
}

/** What's left while drawing `drawn` metres */
export function rollOut(roll: TRoll, drawn: number): TRollOut {
	if (roll.freshLength == null || roll.left == null) {
		return { left: null, opensNewRoll: false, isTooLong: false };
	}
	if (drawn <= roll.left) {
		return { left: roll.left - drawn, opensNewRoll: false, isTooLong: false };
	}
	if (drawn <= roll.freshLength) {
		return { left: roll.freshLength - drawn, opensNewRoll: true, isTooLong: false };
	}
	return { left: 0, opensNewRoll: true, isTooLong: true };
}

export function formatMetres(metres: number): string {
	return `${metres.toFixed(metres >= 10 ? 0 : 1)} m`;
}
