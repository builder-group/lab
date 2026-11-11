import tables from './planning-tables.json';

export type SystemKind = keyof typeof tables.charging.sources;
export type ChargingSource = 'solar' | 'alternator' | 'shore' | 'generator' | 'grid';
export type ChargingChoice = Partial<Record<ChargingSource, boolean>>;

const SOURCES: Record<SystemKind, string[]> = tables.charging.sources;
const AC_SOURCES = tables.charging.acSources as ChargingSource[];
/** A hybrid inverter is always tied to the grid, so the choice isn't offered. */
const ALWAYS_ON: Partial<Record<SystemKind, ChargingSource[]>> = { hybrid: ['grid'] };

export const offersSource = (kind: SystemKind, source: ChargingSource): boolean => SOURCES[kind].includes(source);
const isAlwaysOn = (kind: SystemKind, source: ChargingSource): boolean => ALWAYS_ON[kind]?.includes(source) ?? false;

export const choosableSources = (kind: SystemKind): string[] => SOURCES[kind].filter((source) => !isAlwaysOn(kind, source as ChargingSource));

export function normalizeSources<T extends ChargingChoice>(kind: SystemKind, choice: T): T & Required<ChargingChoice> {
	const on = (source: ChargingSource): boolean => offersSource(kind, source) && (!!choice[source] || isAlwaysOn(kind, source));
	return {
		...choice,
		solar: on('solar'),
		alternator: on('alternator'),
		shore: on('shore'),
		generator: on('generator'),
		grid: on('grid')
	};
}

export function firstAcSource(choice: ChargingChoice): ChargingSource | null {
	return AC_SOURCES.find((source) => choice[source]) ?? null;
}

export const hasAcSource = (choice: ChargingChoice): boolean => firstAcSource(choice) !== null;
