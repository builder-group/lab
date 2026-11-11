export interface SeriesParallelConfig {
	series: number;
	parallel: number;
	label: string;
}

/** Every way to split a count into equal series strings. */
export function factorPairs(count: number): SeriesParallelConfig[] {
	if (!Number.isInteger(count) || count < 1) return [];
	const configs: SeriesParallelConfig[] = [];
	for (let series = 1; series <= count; series++) {
		if (count % series !== 0) continue;
		const parallel = count / series;
		const label = series === count && parallel === 1 ? 'All Series' : series === 1 && parallel === count ? 'All Parallel' : `${series}S${parallel}P`;
		configs.push({ series, parallel, label });
	}
	return configs;
}

export function configDimensions(config: { series: number; parallel: number }): { rows: number; cols: number } {
	const { series, parallel } = config;
	return series * parallel < 1 ? { rows: 1, cols: 1 } : { rows: parallel, cols: series };
}

/** The largest series count that still divides the new total, so changing a count keeps the wiring close. */
export function nearestSeries(count: number, series: number): number {
	const total = Math.max(1, Math.round(count));
	for (let candidate = Math.min(total, Math.max(1, Math.round(series))); candidate > 1; candidate--) {
		if (total % candidate === 0) return candidate;
	}
	return 1;
}
