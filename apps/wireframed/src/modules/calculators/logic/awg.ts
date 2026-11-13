import data from './sizing-tables.json';

export interface Gauge {
	awg: string;
	awgNumeric: number;
	mm2: number;
	ohm_per_km: number;
}

export type ConversionDirection = 'awg-to-mm' | 'mm-to-awg';

export interface Conversion {
	awg: string;
	exactMm2: number;
	nearestStd: number | null;
	ohm_per_km: number;
	/** Only going from mm² to a gauge. */
	inputMm2?: number;
	awgUp?: string | null;
}

/** Thickest first, which is the order the table reads in. */
export const GAUGES: Gauge[] = data.gauges;

const METRIC_SIZES = data.wire.metricSizes;
const STOCKED_GAUGES = data.wire.awgSizes;
const OUGHT_SIZES: Record<string, number> = { '4/0': -3, '0000': -3, '3/0': -2, '000': -2, '2/0': -1, '00': -1, '1/0': 0, '0': 0 };
const SIZE_LARGER_RATIO = 1.05;
const OHM_KM_TO_1000_FT = 0.3048;

export const COMMON_SIZES = [
	{ awg: '4/0', use: 'Battery main cables' },
	{ awg: '2/0', use: 'Inverter cables' },
	{ awg: '1/0', use: 'High-current feeds' },
	{ awg: '4', use: 'DC-DC charger' },
	{ awg: '6', use: 'Solar trunk cable' },
	{ awg: '10', use: 'Branch circuits' },
	{ awg: '14', use: 'Lighting, small loads' }
];

/** The smallest metric size at least this big. Null above the largest. */
export const nextMetricUp = (mm2: number): number | null => METRIC_SIZES.find((size) => size >= mm2 - 1e-9) ?? null;

/** Whether the next metric size is noticeably bigger, rather than a near match. */
export const isSizeLarger = (mm2: number, metric: number): boolean => metric > mm2 * SIZE_LARGER_RATIO;

function gaugeAtLeast(mm2: number): Gauge | null {
	const stocked = STOCKED_GAUGES.find((row) => row.area >= mm2 - 1e-9);
	return stocked ? (GAUGES.find((row) => Math.abs(row.mm2 - stocked.area) < 1e-9) ?? null) : null;
}

function closestGauge(mm2: number): Gauge | null {
	if (!Number.isFinite(mm2)) return null;
	let closest: Gauge | null = null;
	let distance = Number.POSITIVE_INFINITY;
	for (const gauge of GAUGES) {
		const gap = Math.abs(gauge.mm2 - mm2);
		if (gap < distance) {
			distance = gap;
			closest = gauge;
		}
	}
	return closest;
}

export function findGauge(text: string): Gauge | null {
	const value = text.trim().toLowerCase().replace('awg', '').trim();
	const ought = OUGHT_SIZES[value];
	if (ought !== undefined) return GAUGES.find((gauge) => gauge.awgNumeric === ought) ?? null;
	const kcmil = /^(\d+)\s*(kcmil|mcm)$/.exec(value);
	if (kcmil) return GAUGES.find((gauge) => gauge.awg === `${kcmil[1]} kcmil`) ?? null;
	const number = Number.parseInt(value, 10);
	return !Number.isNaN(number) && number >= 1 && number <= 20
		? (GAUGES.find((gauge) => gauge.awgNumeric === number) ?? null)
		: null;
}

export function convertSize(text: string, direction: ConversionDirection): Conversion | null {
	if (!text.trim()) return null;
	if (direction === 'awg-to-mm') {
		const gauge = findGauge(text);
		return gauge
			? { awg: gauge.awg, exactMm2: gauge.mm2, nearestStd: nextMetricUp(gauge.mm2), ohm_per_km: gauge.ohm_per_km }
			: null;
	}
	const mm2 = Number.parseFloat(text);
	if (!Number.isFinite(mm2) || mm2 <= 0) return null;
	const gauge = closestGauge(mm2);
	return gauge
		? {
				awg: gauge.awg,
				exactMm2: gauge.mm2,
				inputMm2: mm2,
				nearestStd: nextMetricUp(mm2),
				awgUp: gaugeAtLeast(mm2)?.awg ?? null,
				ohm_per_km: gauge.ohm_per_km
			}
		: null;
}

export const ohmsPer1000Ft = (ohmPerKm: number): number => Math.round(ohmPerKm * OHM_KM_TO_1000_FT * 1e3) / 1e3;

/** "10 AWG", but "250 kcmil" on its own. */
export const gaugeName = (awg: string): string => (awg.includes('kcmil') ? awg : `${awg} AWG`);
