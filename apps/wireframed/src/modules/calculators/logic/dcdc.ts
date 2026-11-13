import type { StandardId } from '@/modules/electrical';
import { guideDcDc, type FuseFamilyId, type FusedCircuitGuide } from '@/modules/engine';
import { atLeastZero, positiveOr } from './number';
import { DEFAULT_DROP, DEFAULT_STANDARD, NO_STANDARD_CABLE } from './cable';
import { standardProfile } from './standards';
import { cableLabel, limitingRule } from './wireSize';
import tables from './planning-tables.json';

/** A DC-DC charger should take no more than about this share of the alternator. */
export const ALTERNATOR_SHARE = 0.35;
const MEGA_ABOVE_AMPS = 40;
const DEFAULT_BANK_VOLTAGE = 12;

export const CHARGER_RUNGS = tables.dcdc.chargerRungs;
export const DCDC_CHEMISTRIES = tables.dcdc.chemistries;
export const VEHICLE_VOLTAGE = tables.dcdc.vehicleVoltage;
export const DEFAULT_VEHICLE_RUN_M = tables.dcdc.defaultVehicleRunM;
export const DEFAULT_BANK_RUN_M = tables.dcdc.defaultBankRunM;

const FIRST_CHEMISTRY = DCDC_CHEMISTRIES[0] as (typeof DCDC_CHEMISTRIES)[number];
const SMALLEST_RUNG = CHARGER_RUNGS[0] as number;

const chemistryById = (id: unknown) => DCDC_CHEMISTRIES.find((chemistry) => chemistry.id === id);
const largestRungWithin = (predicate: (amps: number) => boolean): number | undefined => [...CHARGER_RUNGS].reverse().find(predicate);

interface ChargerInput {
	alternatorAmps?: unknown;
	batteryAh?: unknown;
	maxChargeRate?: unknown;
	batteryVoltage?: unknown;
	vehicleVoltage?: unknown;
}

/** The plain ratios, without counting the charger's own losses. The page shows these as limits. */
export function chargerLimits(input: ChargerInput) {
	const alternatorAmps = atLeastZero(input.alternatorAmps);
	const batteryAh = atLeastZero(input.batteryAh);
	const maxChargeRate = atLeastZero(input.maxChargeRate);
	const maxFromAlternator = Math.floor(alternatorAmps * ALTERNATOR_SHARE);
	const maxFromBattery = Math.floor(batteryAh * maxChargeRate);
	const limit = Math.min(maxFromAlternator, maxFromBattery);
	return {
		recommended: largestRungWithin((amps) => amps <= limit) ?? SMALLEST_RUNG,
		maxFromAlternator,
		maxFromBattery,
		limitingFactor: maxFromAlternator < maxFromBattery ? 'alternator' : 'battery'
	};
}

/** The largest rung that both the alternator and the battery accept, counting the charger's losses. */
export function recommendCharger(input: ChargerInput) {
	const spare = atLeastZero(input.alternatorAmps) * ALTERNATOR_SHARE;
	const batteryLimit = Math.floor(atLeastZero(input.batteryAh) * atLeastZero(input.maxChargeRate));
	const inputVoltage = positiveOr(input.vehicleVoltage, VEHICLE_VOLTAGE);
	const outputVoltage = positiveOr(input.batteryVoltage, DEFAULT_BANK_VOLTAGE);
	const draws = (chargerAmps: number): number =>
		guideDcDc({
			chargerAmps,
			inputVoltage,
			outputVoltage,
			temperatureRating: 90,
			ambientC: 30,
			inputLengthM: DEFAULT_VEHICLE_RUN_M,
			outputLengthM: DEFAULT_BANK_RUN_M,
			allowedVoltageDrop: DEFAULT_DROP,
			installationStandard: DEFAULT_STANDARD,
			inputFamily: 'midi',
			outputFamily: 'midi'
		}).input.current;
	const alternatorAccepts = (amps: number): boolean => draws(amps) <= spare;
	const amps = largestRungWithin((rung) => rung <= batteryLimit && alternatorAccepts(rung)) ?? null;
	const nextUp = CHARGER_RUNGS.find((rung) => rung > (amps ?? 0));
	const limitedBy = nextUp === undefined ? 'range' : alternatorAccepts(nextUp) ? 'battery' : 'alternator';
	return { amps, limitedBy };
}

function fuseFamilyFor(side: FusedCircuitGuide): FuseFamilyId {
	return side.current > MEGA_ABOVE_AMPS ? 'mega' : side.fuse.underMin ? 'blade' : 'midi';
}

const FUSE_LABELS: Record<string, string> = { blade: 'blade', midi: 'MIDI', mega: 'MEGA' };

function describeSide(side: FusedCircuitGuide, family: FuseFamilyId) {
	const cable = cableLabel(side.cable);
	return {
		voltage: side.voltage,
		current: side.current,
		currentLabel: side.currentLabel,
		cable,
		cableMm2: cable === NO_STANDARD_CABLE ? null : side.cable.suggestedSize,
		cableRule: limitingRule(side.cable),
		lengthM: side.lengthM,
		voltageDropPercent: side.cable.voltageDropPercent,
		fuseAmps: side.fuse.rating,
		fuseType: FUSE_LABELS[family] ?? family,
		fuseAtMax: side.fuse.atMax
	};
}

export type DcDcSide = ReturnType<typeof describeSide>;

export interface DcDcInput {
	chargerAmps?: unknown;
	batteryAh?: unknown;
	driveHours?: unknown;
	alternatorAmps?: unknown;
	batteryVoltage?: unknown;
	vehicleVoltage?: unknown;
	batteryTypeId?: string;
	dodPercent?: unknown;
	vehicleLengthM?: unknown;
	bankLengthM?: unknown;
	allowedVoltageDrop?: unknown;
	installationStandard?: StandardId;
	wireUnit?: 'mm2' | 'AWG';
}

export function sizeDcDc(input: DcDcInput) {
	const chargerAmps = atLeastZero(input.chargerAmps);
	const batteryAh = atLeastZero(input.batteryAh);
	const driveHours = atLeastZero(input.driveHours);
	const alternatorAmps = atLeastZero(input.alternatorAmps);
	const batteryVoltage = positiveOr(input.batteryVoltage, DEFAULT_BANK_VOLTAGE);
	const vehicleVoltage = positiveOr(input.vehicleVoltage, VEHICLE_VOLTAGE);
	const chemistry = chemistryById(input.batteryTypeId) ?? FIRST_CHEMISTRY;
	const dodPercent = positiveOr(input.dodPercent, chemistry.dod);
	const usableAh = (batteryAh * dodPercent) / 100;
	const maxFromBattery = Math.floor(batteryAh * chemistry.maxChargeRate);
	const effectiveAmps = Math.min(chargerAmps, maxFromBattery || chargerAmps);
	const ahPerDrive = effectiveAmps * driveHours;

	const installationStandard = input.installationStandard ?? DEFAULT_STANDARD;
	const standard = standardProfile(installationStandard);
	const circuit = {
		chargerAmps,
		inputVoltage: vehicleVoltage,
		outputVoltage: batteryVoltage,
		temperatureRating: standard.defaultTempRating,
		ambientC: standard.defaultAmbientC,
		inputLengthM: atLeastZero(input.vehicleLengthM, DEFAULT_VEHICLE_RUN_M),
		outputLengthM: atLeastZero(input.bankLengthM, DEFAULT_BANK_RUN_M),
		allowedVoltageDrop: positiveOr(input.allowedVoltageDrop, DEFAULT_DROP),
		installationStandard,
		preferredUnit: input.wireUnit ?? 'mm2'
	};
	const firstPass = guideDcDc({ ...circuit, inputFamily: 'midi', outputFamily: 'midi' });
	const inputFamily = fuseFamilyFor(firstPass.input);
	const outputFamily = fuseFamilyFor(firstPass.output);
	const guide = guideDcDc({ ...circuit, inputFamily, outputFamily });
	const vehicleSide = describeSide(guide.input, inputFamily);
	const alternatorDraw = vehicleSide.current;
	const alternatorLoad = alternatorAmps > 0 ? (alternatorDraw / alternatorAmps) * 100 : 0;

	return {
		usableAh,
		ahPerDrive,
		whPerDrive: ahPerDrive * batteryVoltage,
		percentPerDrive: usableAh > 0 ? Math.min((ahPerDrive / usableAh) * 100, 100) : 0,
		hoursToFull: effectiveAmps > 0 ? usableAh / effectiveAmps : 0,
		exceedsBatteryRate: maxFromBattery > 0 && chargerAmps > maxFromBattery,
		maxFromBattery,
		temperatureRating: standard.defaultTempRating,
		ambientC: standard.defaultAmbientC,
		chargerWatts: chargerAmps * batteryVoltage,
		vehicleSide,
		bankSide: describeSide(guide.output, outputFamily),
		alternatorDraw,
		alternatorLoad,
		alternatorOverloaded: alternatorLoad > ALTERNATOR_SHARE * 100
	};
}
