import type { TCore } from '@/environment/core';
import { materialLook, shortMaterialName, type TLineLook } from './looks';

/** One roll you can pick up: the undecided one, or a material on the parts list */
export interface TRoll {
	materialId: string | null;
	name: string;
	/** What tells it from the other rolls at a glance */
	shortName: string;
	definition: TCore.PartDefinition | null;
	look: TLineLook;
	/** The lengths it comes in, in metres. Empty when it is cut to any length, or undecided. */
	lengths: number[];
	/** The size of the roll `left` is on */
	rollLength: number | null;
	/** The most that's left on any roll of the plan, or a whole roll before there's a plan */
	left: number | null;
	/** Metres each planned connection takes, longest first */
	demands: number[];
	/** Metres drawn so far, for a material cut to any length */
	used: number;
	/** How many rolls the plan holds */
	rollCount: number;
	isEstimate: boolean;
}

/** The undecided roll has no colour of its own */
const UNDECIDED_LOOK: TLineLook = { color: 'var(--kind-neutral-mid)', tint: 'var(--color-hover)', pattern: 'solid', stripes: [] };

/** Rounding that a sum of lengths can pick up, in metres. The analysis allows the same. */
const LENGTH_TOLERANCE = 1e-6;

interface TPlannedRoll {
	length: number;
	used: number;
	demands: number[];
}

/**
 * Where connections go on rolls, as the analysis works it out: longest first, each onto the first roll with room for it,
 * opening the longest size when none has room, and then each roll shrinks to the shortest size that still holds it. It runs
 * here too because the numbers have to move with the pointer while a connection is being drawn.
 */
export function planRolls(demands: number[], lengths: number[]): TPlannedRoll[] {
	const longest = Math.max(0, ...lengths);
	const rolls: { used: number; demands: number[] }[] = [];
	for (const demand of [...demands].sort((a, b) => b - a)) {
		const roll = rolls.find((one) => one.used + demand <= longest + LENGTH_TOLERANCE);
		if (roll != null) {
			roll.used += demand;
			roll.demands.push(demand);
		} else {
			rolls.push({ used: demand, demands: [demand] });
		}
	}
	return rolls.map((roll) => ({ ...roll, length: lengths.filter((length) => length + LENGTH_TOLERANCE >= roll.used).reduce((least, length) => Math.min(least, length), longest) }));
}

/** What the sidebar, the panel and the cards all read: the most left, on which size of roll */
export function rollStanding(definition: TCore.PartDefinition, plan: TCore.RollPlan | undefined): { lengths: number[]; left: number | null; rollLength: number | null; rollCount: number; isEstimate: boolean } {
	const lengths = definition.material?.rollLengths ?? [];
	const rolls = plan?.rolls ?? [];
	if (lengths.length === 0) {
		return { lengths, left: null, rollLength: null, rollCount: rolls.length, isEstimate: plan?.isEstimate ?? false };
	}
	if (rolls.length === 0) {
		// With nothing drawn, the plan would start on the shortest size
		const shortest = Math.min(...lengths);
		return { lengths, left: shortest, rollLength: shortest, rollCount: 0, isEstimate: false };
	}
	const most = rolls.reduce((best, roll) => (roll.leftover > best.leftover ? roll : best));
	return { lengths, left: most.leftover, rollLength: most.length, rollCount: rolls.length, isEstimate: plan?.isEstimate ?? false };
}

export function rollsOf(project: TCore.Project, analysis: TCore.Analysis | null, kinds: Map<string, TCore.PortKind>): TRoll[] {
	const rolls: TRoll[] = [{ materialId: null, name: 'Undecided', shortName: 'Undecided', definition: null, look: UNDECIDED_LOOK, lengths: [], rollLength: null, left: null, demands: [], used: 0, rollCount: 0, isEstimate: false }];
	for (const [materialId, part] of Object.entries(project.parts)) {
		if (part.definition.material == null) {
			continue;
		}
		const plan = analysis?.materials.rollPlans.find((one) => one.materialId === materialId);
		const standing = rollStanding(part.definition, plan);
		rolls.push({
			materialId,
			name: part.definition.name,
			shortName: shortMaterialName(part.definition.name),
			definition: part.definition,
			look: materialLook(part.definition, null, kinds),
			lengths: standing.lengths,
			rollLength: standing.rollLength,
			left: standing.left,
			demands: (plan?.rolls ?? []).flatMap((roll) => roll.runs.map((run) => run.metres)),
			used: analysis?.materials.lines.find((line) => line.partId === materialId)?.quantity ?? 0,
			rollCount: standing.rollCount,
			isEstimate: standing.isEstimate
		});
	}
	return rolls;
}

export interface TRollOut {
	/** Metres left once this is drawn, as the plan will say */
	left: number | null;
	/** The size of the roll that's on */
	rollLength: number | null;
	/** Drawing this takes one more roll, as one connection can't be joined from leftovers */
	opensNewRoll: boolean;
	/** Longer than any roll sold */
	isTooLong: boolean;
}

/** What's left while drawing `drawn` metres, by planning the rolls with it included */
export function rollOut(roll: TRoll, drawn: number): TRollOut {
	if (roll.lengths.length === 0 || roll.left == null) {
		return { left: null, rollLength: null, opensNewRoll: false, isTooLong: false };
	}
	const longest = Math.max(...roll.lengths);
	if (drawn > longest + LENGTH_TOLERANCE) {
		return { left: 0, rollLength: longest, opensNewRoll: true, isTooLong: true };
	}
	if (drawn <= 0) {
		return { left: roll.left, rollLength: roll.rollLength, opensNewRoll: false, isTooLong: false };
	}
	const plan = planRolls([...roll.demands, drawn], roll.lengths);
	const opensNewRoll = roll.rollCount > 0 && plan.length > roll.rollCount;
	const holding = opensNewRoll ? plan.find((one) => one.demands.includes(drawn)) : null;
	const most = plan.reduce((best, one) => (one.length - one.used > best.length - best.used ? one : best));
	return { left: most.length - most.used, rollLength: (holding ?? most).length, opensNewRoll, isTooLong: false };
}

/** The roll that's on ran out, so the plan moves up to a longer size of it */
export function growsRoll(roll: TRoll, out: TRollOut): boolean {
	return !out.opensNewRoll && roll.rollLength != null && out.rollLength != null && out.rollLength > roll.rollLength + LENGTH_TOLERANCE;
}

export function formatMetres(metres: number): string {
	return `${metres.toFixed(metres >= 10 ? 0 : 1)} m`;
}

/** What's left in words. A length still taken from the drawing is marked as an estimate. */
export function rollLeftText(roll: { isEstimate: boolean }, left: number): string {
	return `${roll.isEstimate ? '~' : ''}${formatMetres(left)}`;
}
