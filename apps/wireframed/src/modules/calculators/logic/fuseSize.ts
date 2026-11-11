import type { StandardId } from '@/modules/electrical';
import { FUSE_FAMILIES, guideFuseSize, guideWireSize, type FuseFamilyId, type FuseGuide } from '@/modules/engine';
import type { WireUnit } from '../units';
import data from './sizing-tables.json';
import { standardProfile } from './standards';
import { cableLabel } from './wireSize';

export interface FuseFamilyInfo {
	id: FuseFamilyId;
	label: string;
	note: string;
	minDesignCurrent?: number;
	maxDesignCurrent?: number;
}

export const FUSE_FAMILY_INFO = data.fuse.families as Record<FuseFamilyId, FuseFamilyInfo>;
export const FUSE_LOAD_TYPES = data.fuse.loadTypes;

export const roundToTenth = (value: number): number => Math.round(value * 10) / 10;

/** Families whose range covers this design current, in the order they're recommended. */
export const familiesInRange = (designCurrent: number): FuseFamilyInfo[] =>
	FUSE_FAMILIES.map((id) => FUSE_FAMILY_INFO[id]).filter(
		(family) =>
			(family.minDesignCurrent === undefined || designCurrent >= family.minDesignCurrent) &&
			(family.maxDesignCurrent === undefined || designCurrent <= family.maxDesignCurrent)
	);

export interface FusePick {
	family: FuseFamilyId;
	ratingA: number;
	label: string;
}

/** The fuse the wire size page pairs with a circuit: the first family in range that isn't at its limit. */
export function pickFuse(amps: number, continuous: boolean, standard: StandardId): FusePick | null {
	const guide = guideFuseSize({ amps, continuous, installationStandard: standard });
	for (const family of familiesInRange(guide.designCurrent)) {
		const row = guide.families.find((candidate) => candidate.family === family.id);
		if (row && !row.atMax && row.rating !== null) return { family: family.id, ratingA: row.rating, label: family.label };
	}
	return null;
}

export type FuseRow = FuseGuide['families'][number] & { info: FuseFamilyInfo };

export interface FuseSizeResult {
	guide: FuseGuide;
	/** Families in range for the design current, whether or not their catalogue reaches it. */
	inRange: FuseRow[];
	/** Those that can carry it, best first. */
	usable: FuseRow[];
	best: FuseRow | null;
	designCurrent: number;
	/** The smallest cable the fuse protects, at reference conditions. Null when no fuse fits. */
	cable: string | null;
}

export function sizeFuse(input: {
	standard: StandardId;
	wireUnit: WireUnit;
	amps: number;
	voltage: number;
	continuous: boolean;
}): FuseSizeResult {
	const { standard, wireUnit, amps, voltage, continuous } = input;
	const guide = guideFuseSize({ amps, continuous, installationStandard: standard });
	const inRange = familiesInRange(guide.designCurrent).flatMap((info) => {
		const row = guide.families.find((candidate) => candidate.family === info.id);
		return row ? [{ ...row, info }] : [];
	});
	const usable = inRange.filter((row) => !row.atMax);
	const best = usable[0] ?? null;
	const profile = standardProfile(standard);
	const cable = best
		? guideWireSize({
				amps,
				voltage,
				lengthM: 0,
				allowedVoltageDrop: profile.vdTargets[0]?.value ?? 3,
				temperatureRating: profile.defaultTempRating,
				ambientC: profile.defaultAmbientC,
				groupedCircuits: 1,
				installationStandard: standard,
				continuous,
				preferredUnit: wireUnit,
				fuseRating: best.rating
			})
		: null;
	return {
		guide,
		inRange,
		usable,
		best,
		designCurrent: roundToTenth(guide.designCurrent),
		cable: cable ? cableLabel(cable.sizing) : null
	};
}

/** Watts are taken at the system voltage and rounded, as the rating lookup expects. */
export const fuseCurrent = (mode: 'watts' | 'amps', watts: number, amps: number, voltage: number): number =>
	mode === 'amps' ? amps : roundToTenth(watts / voltage);
