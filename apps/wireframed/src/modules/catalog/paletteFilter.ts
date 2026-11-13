import type { ComponentMeta, ComponentStats } from './catalog';

/** The palette's filters. */
export interface PaletteFilters {
	dinMount: boolean;
	side: 'dc' | 'ac' | null;
	voltage: number | null;
	phase: 'single' | 'split' | 'three' | null;
	minRating: number | null;
	ports: string[];
	hideDiscontinued: boolean;
}

export const NO_PALETTE_FILTERS: PaletteFilters = { dinMount: false, side: null, voltage: null, phase: null, minRating: null, ports: [], hideDiscontinued: false };
export const SYSTEM_VOLTAGES = [12, 24, 48];
export const RATING_STEPS = [50, 100, 200, 400];
export const PHASES = [
	{ value: 'single', label: 'Single' },
	{ value: 'split', label: 'Split' },
	{ value: 'three', label: 'Three' }
] as const;
export const BUILD_FAMILIES = [
	{ id: 'campervan', label: 'Campervan & RV' },
	{ id: 'marine', label: 'Marine' },
	{ id: 'overland', label: '4x4 & Overland' },
	{ id: 'off-grid', label: 'Off-grid' },
	{ id: 'hybrid', label: 'Hybrid & Home' },
	{ id: 'emergency', label: 'Emergency & Fleet' }
];

const OVER_VOLTAGE = 1.2;

export function countActiveFilters(filters: PaletteFilters): number {
	return [filters.dinMount, filters.side, filters.voltage, filters.phase, filters.minRating !== null, filters.ports.length > 0, filters.hideDiscontinued].filter(Boolean).length;
}

export function passesPaletteFilters(meta: ComponentMeta | undefined, filters: PaletteFilters): boolean {
	const isFiltering = filters.dinMount || filters.side || filters.voltage || filters.phase || filters.minRating !== null || filters.ports.length > 0;
	if (!meta) return !filters.hideDiscontinued && !isFiltering;
	if (filters.hideDiscontinued && meta.discontinued) return false;
	if (!isFiltering) return true;
	if (filters.dinMount && !meta.din) return false;
	if (filters.side && !meta[filters.side]) return false;
	if (!filters.ports.every((port) => meta.types.includes(port))) return false;
	if (filters.minRating !== null && !meta.rated) return false;
	if (filters.phase && !meta.basePhase) return false;
	if (!filters.voltage && !filters.phase && filters.minRating === null) return true;
	const stats: ComponentStats = filters.hideDiscontinued ? meta.activeStats : meta.stats;
	if (filters.voltage) {
		const { voltage } = filters;
		if (stats.voltages && !stats.voltages.some((value) => (meta.battery ? value <= voltage : value === voltage))) return false;
		if (stats.maxVoltage !== null && stats.maxVoltage < voltage * OVER_VOLTAGE) return false;
	}
	if (filters.phase && !stats.phases.includes(filters.phase)) return false;
	return filters.minRating === null || (stats.rating !== null && stats.rating >= filters.minRating);
}

export const matchesFamily = (meta: ComponentMeta | undefined, family: string | null): boolean => !family || !meta || meta.families.length === 0 || meta.families.includes(family);
