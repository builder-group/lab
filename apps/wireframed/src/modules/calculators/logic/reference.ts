import type { ElectricalStandard, InstallationMethod, StandardId } from '@/modules/electrical';
import { ambientDeratingFactor, groupingDeratingFactor } from '@/modules/engine';
import data from './sizing-tables.json';
import { getStandard } from './standards';

export const REFERENCE_RATINGS = [60, 75, 90, 105];

/** The derating in force on the page that opened the table. */
export interface ActiveDerating {
	factor: number;
	ambientC: number;
	circuits: number;
	methodLabel: string;
	methodFactor: number;
	ambientFactor: number;
	groupingFactor: number;
	capColumnC?: number | undefined;
}

export function activeDerating(input: {
	standard: StandardId;
	ambientC: number;
	circuits: number;
	methodId: string;
	rating: number;
}): ActiveDerating {
	const { standard, ambientC, circuits, methodId, rating } = input;
	const method = referenceMethod(standard, methodId);
	const ambientFactor = ambientDeratingFactor(standard, ambientC, rating);
	const groupingFactor = groupingDeratingFactor(standard, circuits);
	return {
		factor: ambientFactor * groupingFactor * method.factor,
		ambientC,
		circuits,
		methodLabel: method.label,
		methodFactor: method.factor,
		ambientFactor,
		groupingFactor,
		capColumnC: method.maxAmpacityColumnC
	};
}

export function referenceMethod(standard: StandardId, methodId: string | undefined): InstallationMethod {
	const { methods } = getStandard(standard);
	return (methods.find((method) => method.id === methodId) ?? methods[0]) as InstallationMethod;
}

/** A base figure after derating, held at the column the method caps it to. */
export function effectiveAmps(base: number, cap: number | undefined, factor: number): number {
	const derated = base * factor;
	return Math.round(cap !== undefined ? Math.min(derated, cap) : derated);
}

type AmpacityTable = ElectricalStandard['ampacity'];

export interface AmpacityRow<Size> {
	size: Size;
	amps: number;
	effective: number | null;
}

export function metricRows(
	table: Pick<AmpacityTable, 'metric'>,
	rating: number,
	active: ActiveDerating | null
): AmpacityRow<number>[] {
	return Object.entries(table.metric[rating] ?? {})
		.map(([size, amps]) => ({
			size: Number(size),
			amps,
			effective: active
				? effectiveAmps(amps, active.capColumnC ? table.metric[active.capColumnC]?.[size] : undefined, active.factor)
				: null
		}))
		.sort((a, b) => a.size - b.size);
}

function gaugeOrder(awg: string): number {
	const index = data.wire.awgSizes.findIndex((row) => row.awg === awg);
	return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

export function awgRows(
	table: Pick<AmpacityTable, 'awg'>,
	rating: number,
	active: ActiveDerating | null
): AmpacityRow<string>[] {
	return Object.entries(table.awg[rating] ?? {})
		.map(([size, amps]) => ({
			size,
			amps,
			effective: active
				? effectiveAmps(amps, active.capColumnC ? table.awg[active.capColumnC]?.[size] : undefined, active.factor)
				: null
		}))
		.sort((a, b) => gaugeOrder(a.size) - gaugeOrder(b.size));
}

/** How a row of the grouping table reads: conductors go in bands, circuits are counted singly. */
export function groupingRowLabel(standard: ElectricalStandard, index: number): string {
	const row = standard.derating.grouping[index];
	if (!row) return '';
	if (standard.derating.groupingCounts !== 'conductors') return String(row.circuits);
	if (row.circuits === 1) return '1–3';
	const next = standard.derating.grouping[index + 1];
	return next ? `${row.circuits}–${next.circuits - 1}` : `${row.circuits}+`;
}

/** The ambient table by insulation column, for a standard with one column per rating. */
export function ambientColumns(standard: ElectricalStandard): { columns: number[]; temps: number[] } | null {
	const byRating = standard.derating.ambientByRating;
	if (!byRating) return null;
	return {
		columns: [60, 75, 90].filter((rating) => byRating[rating]),
		temps: byRating[90]?.map((row) => row.tempC) ?? []
	};
}

export const smallConductorList = (standard: ElectricalStandard): string =>
	Object.entries(standard.smallConductorLimits?.maxOcpdByAwg ?? {})
		.filter(([awg]) => awg !== '18' && awg !== '16')
		.map(([awg, amps]) => `${awg} AWG ≤ ${amps} A`)
		.join(' · ');
