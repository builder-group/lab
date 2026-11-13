import type { StandardId } from '@/modules/electrical';
import { formatWireSize, guideWireSize, type CableSizing, type WireGuide, type WireGuideRow } from '@/modules/engine';
import type { WireUnit } from '../units';
import data from './sizing-tables.json';
import { pickFuse, type FusePick } from './fuseSize';
import { ambientRange, ampacityColumn, bundlingOptions, getStandard, standardProfile } from './standards';

const COMPARISON_ROWS = 6;

export const round2 = (value: number): number => Math.round(value * 100) / 100;

const largestMetric = data.wire.metricSizes[data.wire.metricSizes.length - 1] as number;
const largestGauge = data.wire.awgSizes[data.wire.awgSizes.length - 1] as { awg: string; area: number };

export function exceedsLargestCable(sizing: CableSizing): boolean {
	const largest = sizing.suggestedUnit === 'AWG' ? largestGauge.area : largestMetric;
	return !!sizing.exceedsMaxCapacity || (sizing.suggestedSize ?? 0) > largest + 0.05;
}

export function cableLabel(sizing: CableSizing): string {
	if (sizing.suggestedSize === null || exceedsLargestCable(sizing)) return 'no standard cable';
	return formatWireSize(sizing.suggestedSize, sizing.suggestedUnit === 'AWG' ? 'AWG' : 'mm2');
}

export const largestCableLabel = (unit: WireUnit): string => (unit === 'AWG' ? largestGauge.awg : `${largestMetric}mm²`);

/** The rule that set the size, in words. */
export function limitingRule(sizing: CableSizing): string {
	const texts = sizing.assumptions.map((assumption) => assumption.text);
	if (texts.some((text) => text.startsWith('PV solar-cable minimum sets the final size'))) {
		return 'the 2.5mm² minimum for PV cable';
	}
	if (texts.some((text) => text.startsWith('Minimum wire size: upgraded'))) return 'the 1mm² minimum for DC power wiring';
	switch (sizing.sizingMethod) {
		case 'ampacity':
			return 'ampacity';
		case 'voltage-drop':
			return 'voltage drop';
		case 'both':
			return 'ampacity and voltage drop';
		case 'minimum':
			return 'the minimum size for DC power wiring';
		default:
			return 'no rule';
	}
}

/** What's on the form. Null means nothing has been chosen, so the standard's default applies. */
export interface WireChoices {
	temperatureRating: number | null;
	ambientC: number | null;
	installationMethod: string | null;
	bundled: number;
	allowedVoltageDrop: number;
}

export interface WireConditions {
	temperatureRating: number;
	ambientC: number;
	installationMethod: string;
	groupedCircuits: number;
	allowedVoltageDrop: number;
	ampacityColumn: number;
}

/** Applies a standard's limits to the form, so a choice made under one standard stays valid under another. */
export function resolveWireConditions(standard: StandardId, choices: WireChoices): WireConditions {
	const profile = standardProfile(standard);
	const { methods, defaultMethodId } = getStandard(standard);
	const temperatureRating = choices.temperatureRating ?? profile.defaultTempRating;
	const range = ambientRange(standard, temperatureRating);
	const bundling = bundlingOptions(standard);
	const method =
		methods.find((candidate) => candidate.id === choices.installationMethod) ??
		methods.find((candidate) => candidate.id === defaultMethodId) ??
		methods[0];
	return {
		temperatureRating,
		ambientC: Math.min(range.max, Math.max(range.min, choices.ambientC ?? profile.defaultAmbientC)),
		installationMethod: method?.id ?? defaultMethodId,
		groupedCircuits: bundling ? Math.min(bundling.max, Math.max(1, choices.bundled)) : 1,
		allowedVoltageDrop: profile.vdTargets.some((target) => target.value === choices.allowedVoltageDrop)
			? choices.allowedVoltageDrop
			: (profile.vdTargets[0]?.value ?? choices.allowedVoltageDrop),
		ampacityColumn: ampacityColumn(standard, temperatureRating)
	};
}

export interface WireSizeInput {
	standard: StandardId;
	wireUnit: WireUnit;
	amps: number;
	voltage: number;
	lengthM: number;
	allowedVoltageDrop: number;
	temperatureRating: number;
	ambientC: number;
	groupedCircuits: number;
	installationMethod: string;
	continuous: boolean;
}

export interface WireSizeResult {
	fuse: FusePick | null;
	guide: WireGuide;
	exceeds: boolean;
	label: string;
	rule: string;
	/** A minimum size set the answer, rather than ampacity or voltage drop. */
	minimumSetsSize: boolean;
	ampacityLimits: boolean;
	dropLimits: boolean;
}

export function sizeWire(input: WireSizeInput): WireSizeResult {
	const { standard, wireUnit, ...rest } = input;
	const fuse = pickFuse(input.amps, input.continuous, standard);
	const guide = guideWireSize({
		...rest,
		installationStandard: standard,
		preferredUnit: wireUnit,
		fuseRating: fuse?.ratingA
	});
	const { sizing } = guide;
	const rule = limitingRule(sizing);
	return {
		fuse,
		guide,
		exceeds: exceedsLargestCable(sizing),
		label: cableLabel(sizing),
		rule,
		minimumSetsSize: rule.includes('minimum'),
		ampacityLimits: sizing.sizingMethod === 'ampacity' || sizing.sizingMethod === 'both',
		dropLimits: sizing.sizingMethod === 'voltage-drop' || sizing.sizingMethod === 'both'
	};
}

/** The sizes worth comparing: from the first that passes anything, or the largest if none do. */
export function comparisonRows(rows: WireGuideRow[]): WireGuideRow[] {
	const starts = [rows.findIndex((row) => row.passesAmpacity), rows.findIndex((row) => row.passesVoltageDrop)].filter(
		(index) => index >= 0
	);
	if (starts.length === 0) return rows.slice(-COMPARISON_ROWS);
	const start = Math.min(...starts);
	return rows.slice(start, start + COMPARISON_ROWS);
}
