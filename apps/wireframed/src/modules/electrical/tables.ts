import raw from './data/tables.json';

export type StandardId = 'iec' | 'abyc' | 'nec';

export interface ElectricalStandard {
	id: StandardId;
	label: string;
	shortLabel: string;
	coverage: string;
	description: string;
	defaultAcVoltage: number;
	ampacity: {
		awg: Record<string, Record<string, number>>;
		metric: Record<string, Record<string, number>>;
		citation: string;
		citationUrl?: string;
		basis: string;
		publishedRatings?: number[];
	};
	derating: {
		ambient: { tempC: number; factor: number }[];
		ambientByRating?: Record<string, { tempC: number; factor: number }[]>;
		ambientCitation: string;
		grouping: { circuits: number; factor: number }[];
		groupingCitation: string;
		groupingCounts?: 'conductors';
	};
	voltageDrop: {
		critical: number;
		nonCritical: number;
		presets: number[];
		presetLabels: Record<string, string>;
		citation: string;
	};
	continuous: { factor: number; citation: string };
	methods: InstallationMethod[];
	defaultMethodId: string;
	defaultTempRating: number | null;
	defaultAmbientC: number;
	dcMinimum?: { mm2: number; citation: string };
	minimumConductor?: { awg: string; citation: string };
	terminationLimit?: { thresholdAmps: number; lowColumnC: number; highColumnC: number; citation: string };
	smallConductorLimits?: { maxOcpdByAwg: Record<string, number>; citation: string };
}

export interface InstallationMethod {
	id: string;
	label: string;
	description: string;
	factor: number;
	citation: string;
	/** A method with its own table, such as NEC free air. */
	ampacity?: { awg: Record<string, Record<string, number>>; metric: Record<string, Record<string, number>>; citation: string };
	maxAmpacityColumnC?: number;
}

interface ElectricalTables {
	standards: Record<StandardId, ElectricalStandard>;
	awgSizes: { awg: string; area: number }[];
	mm2Sizes: number[];
}

export const tables = raw as unknown as ElectricalTables;

export const STANDARD_IDS: StandardId[] = ['iec', 'abyc', 'nec'];

