import type { StandardId } from '@/modules/electrical';
import { guideInverter, type FuseFamilyId, type FusedCircuitGuide } from '@/modules/engine';
import { INVERTER_EFFICIENCY } from './energy-budget';
import { atLeastZero, positiveOr, toNumber } from './number';
import { DEFAULT_DROP, DEFAULT_STANDARD, NO_STANDARD_CABLE } from './cable';
import { standardProfile } from './standards';
import { cableLabel, limitingRule } from './wireSize';
import tables from './planning-tables.json';

const DEFAULT_SURGE_MULTIPLIER = 3;
const DEFAULT_POWER_FACTOR = 0.8;
const DEFAULT_BANK_VOLTAGE = 12;
const CLASS_T_FROM_AMPS = 300;
const COMMON_INVERTER_LIMIT_W = 3000;
const HIGH_12V_CURRENT_A = 200;
/** An inverter rides through about twice its rating for a few seconds. */
const SURGE_RATING_RATIO = 2;

export const INVERTER_RUNGS = tables.inverter.rungs;
export const INVERTER_HEADROOM = tables.inverter.headroom;
export const DEFAULT_INVERTER_RUN_M = tables.inverter.defaultRunM;
export const RUNTIME_CHEMISTRIES = tables.inverter.runtimeChemistries;

export interface QuickAddAppliance {
	label: string;
	watts: number;
	surge: boolean;
	category: string;
}

export const QUICK_ADD_APPLIANCES: QuickAddAppliance[] = tables.inverter.quickAdd;
export const DEFAULT_APPLIANCES: QuickAddAppliance[] = tables.inverter.defaultLoads;

export function groupAppliances(appliances: QuickAddAppliance[] = QUICK_ADD_APPLIANCES): Record<string, QuickAddAppliance[]> {
	const groups: Record<string, QuickAddAppliance[]> = {};
	for (const appliance of appliances) (groups[appliance.category] ??= []).push(appliance);
	return groups;
}

export function vaToWatts(va: unknown, powerFactor: number = DEFAULT_POWER_FACTOR): number {
	const rating = toNumber(va);
	return rating > 0 ? Math.round(rating * powerFactor) : 0;
}

export function inverterWattsNeeded(continuous: unknown, surge: unknown = 0): number {
	return Math.max(toNumber(continuous) * INVERTER_HEADROOM, toNumber(surge) / SURGE_RATING_RATIO);
}

export function inverterRung(continuous: unknown, surge: unknown = 0): number | null {
	const needed = inverterWattsNeeded(continuous, surge);
	return INVERTER_RUNGS.find((rung) => rung >= needed) ?? null;
}

const FUSE_LABELS: Record<string, string> = { midi: 'MIDI', mega: 'MEGA', 'class-t': 'Class T' };

function fuseFamilyFor(circuit: FusedCircuitGuide): FuseFamilyId {
	return circuit.fuse.rating >= CLASS_T_FROM_AMPS ? 'class-t' : circuit.fuse.underMin ? 'midi' : 'mega';
}

export interface InverterLoad {
	label?: string;
	watts: unknown;
	surge?: boolean;
}

export interface InverterInput {
	batteryVoltage?: unknown;
	surgeMultiplier?: unknown;
	cableLengthM?: unknown;
	allowedVoltageDrop?: unknown;
	loads?: unknown;
	sizeFor?: 'all' | 'largest';
	continuousWatts?: unknown;
	surgeWatts?: unknown;
	inverterW?: unknown;
	installationStandard?: StandardId;
	wireUnit?: 'mm2' | 'AWG';
}

export function sizeInverter(input: InverterInput = {}) {
	const batteryVoltage = positiveOr(input.batteryVoltage, DEFAULT_BANK_VOLTAGE);
	const surgeMultiplier = positiveOr(input.surgeMultiplier, DEFAULT_SURGE_MULTIPLIER);
	const cableLengthM = Math.max(toNumber(input.cableLengthM, DEFAULT_INVERTER_RUN_M), 0);
	const allowedVoltageDrop = positiveOr(input.allowedVoltageDrop, DEFAULT_DROP);
	const loads = Array.isArray(input.loads) ? (input.loads as InverterLoad[]) : null;
	const sizeFor = input.sizeFor === 'largest' && loads && loads.length > 0 ? 'largest' : 'all';
	const peakOf = (load: InverterLoad): number => (load.surge ? toNumber(load.watts) * surgeMultiplier : toNumber(load.watts));

	const listContinuous = loads ? loads.reduce((sum, load) => sum + toNumber(load.watts), 0) : toNumber(input.continuousWatts);
	const largest =
		sizeFor === 'largest' && loads
			? loads.reduce((biggest, load) => (toNumber(load.watts) > toNumber(biggest.watts) ? load : biggest), loads[0] as InverterLoad)
			: null;
	const totalContinuous = largest ? toNumber(largest.watts) : listContinuous;
	const totalSurge = largest && loads
		? Math.max(...loads.map(peakOf))
		: loads
			? loads.reduce((sum, load) => sum + peakOf(load), 0)
			: toNumber(input.surgeWatts, totalContinuous);

	const chosenInverter = positiveOr(input.inverterW, 0) || null;
	const inverterSize = chosenInverter ?? inverterRung(totalContinuous, totalSurge);
	const recommendedInverter = inverterSize ?? (INVERTER_RUNGS[INVERTER_RUNGS.length - 1] as number);

	const installationStandard = input.installationStandard ?? DEFAULT_STANDARD;
	const standard = standardProfile(installationStandard);
	const circuitFor = (continuousWatts: number, fuseFamily: FuseFamilyId): FusedCircuitGuide =>
		guideInverter({
			continuousWatts,
			bankVoltage: batteryVoltage,
			temperatureRating: standard.defaultTempRating,
			ambientC: standard.defaultAmbientC,
			lengthM: cableLengthM,
			allowedVoltageDrop,
			installationStandard,
			fuseFamily,
			preferredUnit: input.wireUnit ?? 'mm2'
		});

	const asMega = circuitFor(recommendedInverter, 'mega');
	const family = fuseFamilyFor(asMega);
	const circuit = family === 'mega' ? asMega : circuitFor(recommendedInverter, family);
	const dcCurrent = circuitFor(totalContinuous, 'mega').current;
	const recommendedCable = cableLabel(circuit.cable);

	return {
		totalContinuous,
		totalSurge,
		listContinuous,
		sizeFor,
		largestLabel: largest?.label ?? null,
		dcCurrent,
		recommendedInverter,
		circuitCurrent: circuit.current,
		recommendedFuse: circuit.fuse.rating,
		fuseType: FUSE_LABELS[family] as string,
		recommendedCable,
		recommendedCableMm2: recommendedCable === NO_STANDARD_CABLE ? null : circuit.cable.suggestedSize,
		temperatureRating: standard.defaultTempRating,
		ambientC: standard.defaultAmbientC,
		cableRule: limitingRule(circuit.cable),
		cableLengthM,
		voltageDropPercent: circuit.cable.voltageDropPercent,
		exceedsCommonInverter: totalContinuous > COMMON_INVERTER_LIMIT_W,
		tooBigForOne: inverterSize === null,
		surgeRaisedSize: !chosenInverter && inverterSize !== null && inverterSize > (inverterRung(totalContinuous) ?? Number.POSITIVE_INFINITY),
		highDcCurrentFor12V: dcCurrent > HIGH_12V_CURRENT_A && batteryVoltage === 12
	};
}

export function inverterRuntime(input: { batteryVoltage?: unknown; efficiency?: unknown; batteryAh?: unknown; dod?: unknown; loadWatts?: unknown }) {
	const batteryVoltage = positiveOr(input.batteryVoltage, DEFAULT_BANK_VOLTAGE);
	const efficiency = positiveOr(input.efficiency, INVERTER_EFFICIENCY);
	const batteryAh = atLeastZero(input.batteryAh);
	const dod = atLeastZero(input.dod, (RUNTIME_CHEMISTRIES[0] as { dod: number }).dod);
	const loadWatts = toNumber(input.loadWatts);
	const usableAh = (batteryAh * dod) / 100;
	const usableWh = usableAh * batteryVoltage;
	const runtimeHours = loadWatts > 0 ? usableWh / (loadWatts / efficiency) : 0;
	return { usableAh, usableWh, runtimeHours, runtimeMinutes: runtimeHours * 60 };
}
