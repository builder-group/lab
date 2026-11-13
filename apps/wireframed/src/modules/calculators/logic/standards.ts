import { tables, type ElectricalStandard, type InstallationMethod, type StandardId } from '@/modules/electrical';
import data from './sizing-tables.json';

export interface DropTarget {
	value: number;
	label: string;
}

export interface InsulationOption {
	value: number;
	description: string;
}

export interface BundlingOptions {
	counts: 'circuits' | 'conductors';
	max: number;
	presets: number[];
}

/** What a standard offers the sizing pages: its table citations, defaults and voltage drop targets. */
export interface StandardProfile {
	id: StandardId;
	name: string;
	defaultTempRating: number;
	defaultAmbientC: number;
	vdTargets: DropTarget[];
	vdCitation: string;
	ampacityCitation: string;
	ampacityBasis: string;
	ambientCitation: string;
	groupingCitation: string;
	continuousCitation: string;
	offersBundling: boolean;
	bundlingNote?: string;
}

const FALLBACK_TEMP_RATING = 90;

export const getStandard = (id: StandardId): ElectricalStandard => tables.standards[id];

export function standardProfile(id: StandardId): StandardProfile {
	const standard = getStandard(id);
	const extra = data.standards[id];
	return {
		id,
		name: extra.name,
		defaultTempRating: standard.defaultTempRating ?? FALLBACK_TEMP_RATING,
		defaultAmbientC: standard.defaultAmbientC,
		vdTargets: extra.vdTargets,
		vdCitation: extra.vdCitation,
		ampacityCitation: standard.ampacity.citation,
		ampacityBasis: standard.ampacity.basis,
		ambientCitation: standard.derating.ambientCitation,
		groupingCitation: standard.derating.groupingCitation,
		continuousCitation: standard.continuous.citation,
		offersBundling: extra.offersBundling,
		...('bundlingNote' in extra ? { bundlingNote: extra.bundlingNote } : {})
	};
}

export const insulationOptions = (id: StandardId): InsulationOption[] => data.standards[id].insulation;

export const installationMethods = (id: StandardId): InstallationMethod[] => getStandard(id).methods;

/** Null where the standard rates cable run singly, as ABYC does. */
export const bundlingOptions = (id: StandardId): BundlingOptions | null =>
	data.standards[id].bundling as BundlingOptions | null;

/** The hottest ambient the standard rates this insulation at. */
export function ambientRange(id: StandardId, rating: number): { min: number; max: number } {
	const { derating, defaultAmbientC } = getStandard(id);
	const rows = derating.ambientByRating
		? (derating.ambientByRating[rating] ?? derating.ambientByRating[90] ?? derating.ambient)
		: derating.ambient;
	const usable = rows.filter((row) => row.tempC < rating && row.factor > 0).map((row) => row.tempC);
	return { min: 0, max: usable.length > 0 ? Math.max(...usable) : defaultAmbientC };
}

export const ambientPresets = (id: StandardId, rating: number): number[] => {
	const { max } = ambientRange(id, rating);
	return [30, 40, 50, 60].filter((preset) => preset <= max);
};

/** The table column a rating reads: a standard that doesn't publish a column sizes on its 90 °C figures. */
export function ampacityColumn(id: StandardId, rating: number): number {
	const published = getStandard(id).ampacity.publishedRatings;
	return published && !published.includes(rating) ? 90 : rating;
}

export const isRatingPublished = (standard: ElectricalStandard, rating: number): boolean =>
	standard.ampacity.publishedRatings?.includes(rating) ?? true;

/** Two conductors to a DC or single-phase circuit. */
export const conductorCount = (circuits: number): number => circuits * 2;

export const WIRE_LOAD_TYPES = data.wireLoadTypes;
