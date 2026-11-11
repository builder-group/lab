import type { StandardId } from '@/modules/electrical';
import { getDiagramDefaults, sizingBuffers } from '@/modules/settings/store';
import { getEngine } from './runtime';

export interface CableSizing {
	isManufacturerOverride?: boolean;
	suggestedSize: number | null;
	suggestedUnit: string;
	suggestedSizeDisplay: string;
	exceedsMaxCapacity: boolean;
	ampacity: number | null;
	voltageDropPercent: number | null;
	currentAmps: number | null;
	currentSource: string;
	assumptions: { text: string; category: string }[];
	warning?: string | null;
	sizingMethod?: string;
	ampacitySizeDisplay?: string | null;
	voltageDropSizeDisplay?: string | null;
}

/** IEC countries buy cable in mm², and US marine and NEC work in AWG, unless the settings say otherwise for that standard. */
export function preferredCableUnit(standard: StandardId): 'mm2' | 'AWG' {
	const defaults = getDiagramDefaults();
	if (defaults.installationStandard === standard) return defaults.preferredUnit;
	return standard === 'iec' ? 'mm2' : 'AWG';
}

interface CableConditions {
	installationStandard: StandardId;
	allowedVoltageDrop: number;
	temperatureRating: number;
	ambientC: number;
}

export interface WireGuideRow {
	mm2: number;
	label: string;
	awg: string;
	baseAmpacity: number | null;
	deratedAmpacity: number | null;
	passesAmpacity: boolean;
	voltageDropVolts: number;
	voltageDropPercent: number;
	passesVoltageDrop: boolean;
}

export interface WireGuide {
	circuitCurrent: number;
	designCurrent: number;
	loadMultiplier: number;
	fuseRating: number | null;
	designCurrentFromFuse: boolean;
	ambientFactor: number;
	groupingFactor: number;
	methodFactor: number;
	methodLabel: string;
	combinedDerating: number;
	requiredAmpacity: number;
	roundTripLengthM: number;
	voltageDropConductorTempC: number;
	voltageDropConductorTempCitation: string;
	rows: WireGuideRow[];
	sizing: CableSizing;
}

export function guideWireSize(
	input: CableConditions & {
		amps: number;
		voltage: number;
		lengthM: number;
		groupedCircuits: number;
		continuous: boolean;
		installationMethod?: string | undefined;
		preferredUnit?: 'mm2' | 'AWG' | undefined;
		fuseRating?: number | undefined;
	}
): WireGuide {
	const options = JSON.stringify({
		...input,
		preferredUnit: input.preferredUnit ?? preferredCableUnit(input.installationStandard),
		buffers: sizingBuffers()
	});
	return JSON.parse(getEngine().guide_wire_size(options)) as WireGuide;
}

/** What a conductor carries from the standard's table. Null when the table has no figure for it. */
export function guideConductorAmpacity(mm2: number, temperatureRating: number, standard: StandardId): number | null {
	const amps = getEngine().guide_conductor_ampacity(mm2, temperatureRating, standard);
	return Number.isNaN(amps) ? null : amps;
}

export const ambientDeratingFactor = (standard: StandardId, ambientC: number, temperatureRating?: number): number =>
	getEngine().ambient_derating_factor(standard, ambientC, temperatureRating);

export const groupingDeratingFactor = (standard: StandardId, count: number): number =>
	getEngine().grouping_derating_factor(standard, count, undefined);

/** The standard's installation method for an id, or its reference method when the id isn't one of its own. */
export const installationMethodId = (standard: StandardId, method?: string | null): string =>
	getEngine().installation_method_id(standard, method ?? undefined);

/** The largest breaker allowed for a draw. Null when none fits. */
export function breakerAtMost(input: {
	drawAmps: number;
	continuous: boolean;
	family: string;
	installationStandard: StandardId;
	ceilingAmps?: number;
}): number | null {
	const options = JSON.stringify({ ...input, buffers: sizingBuffers() });
	return JSON.parse(getEngine().breaker_at_most(options)) as number | null;
}

export const FUSE_FAMILIES = ['blade', 'midi', 'anl', 'mega', 'class-t'] as const;
export type FuseFamilyId = (typeof FUSE_FAMILIES)[number];

export interface FuseGuide {
	circuitCurrent: number;
	designCurrent: number;
	loadMultiplier: number;
	families: { family: FuseFamilyId; rating: number; atMax: boolean; underMin: boolean }[];
}

export function guideFuseSize(input: {
	amps: number;
	continuous: boolean;
	installationStandard: StandardId;
}): FuseGuide {
	const options = JSON.stringify({ ...input, families: FUSE_FAMILIES, buffers: sizingBuffers() });
	return JSON.parse(getEngine().guide_fuse_size(options)) as FuseGuide;
}

export interface SolarGuide {
	parallelStrings: number;
	coldVocFactor: number;
	stringVoc: number;
	coldVoc: number;
	totalIsc: number;
	totalImp: number;
	totalWattage: number;
	requiredChargeCurrent: number;
	cable: CableSizing;
	chargingVoltage: number;
	stringVmp: number;
	pvDesignCurrent: number;
	cableDesignCurrent: number;
	arrayOcpd: number;
	arrayOcpdAtMax: boolean;
	stringFuseNeeded: boolean;
	stringFuse: number;
	stringFuseAtMax: boolean;
	/** One per series count asked for in `splits`, in the same order. */
	splits: { stringVoc: number; coldVoc: number; stringIsc: number }[];
}

export function guideSolarArray(
	input: CableConditions & {
		panelWatts: number;
		vmp: number;
		imp: number;
		voc: number;
		isc: number;
		count: number;
		series: number;
		systemVoltage: number;
		siteMinTempC: number;
		lengthM: number;
		preferredUnit?: 'mm2' | 'AWG' | undefined;
		splits?: number[] | undefined;
	}
): SolarGuide {
	const options = JSON.stringify({
		...input,
		preferredUnit: input.preferredUnit ?? preferredCableUnit(input.installationStandard),
		splits: input.splits ?? []
	});
	return JSON.parse(getEngine().guide_solar_array(options)) as SolarGuide;
}

export interface CircuitLegGuide {
	voltage: number;
	current: number;
	currentLabel: string;
	designCurrent: number;
	cable: CableSizing;
	fuse?: { rating: number; family: string } | null;
}

/** A leg sized with a fuse family, which always comes back with its fuse. */
export interface FusedCircuitGuide extends CircuitLegGuide {
	lengthM: number;
	fuse: { rating: number; family: string; atMax: boolean; underMin: boolean };
}

export function guideInverter(
	input: CableConditions & {
		continuousWatts: number;
		bankVoltage: number;
		lengthM: number;
		fuseFamily: FuseFamilyId;
		preferredUnit?: 'mm2' | 'AWG' | undefined;
	}
): FusedCircuitGuide {
	const options = JSON.stringify({
		...input,
		preferredUnit: input.preferredUnit ?? preferredCableUnit(input.installationStandard),
		buffers: sizingBuffers()
	});
	return JSON.parse(getEngine().guide_inverter(options)) as FusedCircuitGuide;
}

export function guideCircuit(
	input: CableConditions & {
		amps: number;
		voltage: number;
		lengthM: number;
		fuseFamily: FuseFamilyId;
		preferredUnit?: 'mm2' | 'AWG' | undefined;
	}
): CircuitLegGuide {
	return JSON.parse(getEngine().guide_circuit(JSON.stringify({ ...input, buffers: sizingBuffers() }))) as CircuitLegGuide;
}

export interface DcDcGuide {
	input: FusedCircuitGuide;
	output: FusedCircuitGuide;
}

export function guideDcDc(
	input: CableConditions & {
		chargerAmps: number;
		inputVoltage: number;
		outputVoltage: number;
		inputLengthM: number;
		outputLengthM: number;
		inputFamily: FuseFamilyId;
		outputFamily: FuseFamilyId;
		preferredUnit?: 'mm2' | 'AWG' | undefined;
	}
): DcDcGuide {
	const options = JSON.stringify({
		...input,
		preferredUnit: input.preferredUnit ?? preferredCableUnit(input.installationStandard),
		buffers: sizingBuffers()
	});
	return JSON.parse(getEngine().guide_dcdc(options)) as DcDcGuide;
}
