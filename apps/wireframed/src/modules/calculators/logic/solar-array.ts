import type { StandardId } from '@/modules/electrical';
import { guideSolarArray } from '@/modules/engine';
import { chargingVoltageFor } from './energy-budget';
import { atLeastZero, toNumber } from './number';
import { factorPairs } from './series-parallel';
import { DEFAULT_DROP, DEFAULT_STANDARD, NO_STANDARD_CABLE } from './cable';
import { standardProfile } from './standards';
import { cableLabel, limitingRule } from './wireSize';
import tables from './planning-tables.json';

export const DEFAULT_SOLAR_RUN_M = tables.solar.defaultRunM;
export const DEFAULT_SITE_MIN_TEMP_C = tables.solar.defaultSiteMinTempC;
export const SOLAR_CHARGE_FACTOR = tables.solar.solarFactor;
export const SOLAR_CHARGE_CHEMISTRIES = tables.solar.chargeChemistries;

// An MPPT needs its PV voltage this far clear of the battery, and panels fall short of Vmp when hot.
const MIN_HEADROOM_V = 5;
const HOT_VMP_FACTOR = 0.88;
const ISC_ADVISORY_FACTOR = 1.25;

export interface LadderMppt {
	name: string;
	maxPvVoltage: number;
	maxChargeCurrent: number;
	maxPvShortCircuitCurrent: number;
	brand: string;
	batteryVoltages: number[];
	componentId: string;
}

const MPPT_LADDER: LadderMppt[] = tables.solar.mpptLadder;

export function minStringVmp(systemVoltage: number): number {
	return Math.max(systemVoltage + MIN_HEADROOM_V, (chargingVoltageFor(systemVoltage) + 1) / HOT_VMP_FACTOR);
}

const ceilTenth = (value: number): number => Math.ceil(value * 10) / 10;

export interface SolarInput {
	panelWatts?: unknown;
	vmp?: unknown;
	imp?: unknown;
	voc?: unknown;
	isc?: unknown;
	count?: unknown;
	series?: unknown;
	systemVoltage?: unknown;
	brand?: string;
	cableLengthM?: unknown;
	allowedVoltageDrop?: unknown;
	siteMinTempC?: unknown;
	installationStandard?: StandardId;
	wireUnit?: 'mm2' | 'AWG';
}

export function sizeSolarArray(input: SolarInput) {
	const panelWatts = atLeastZero(input.panelWatts);
	const vmp = atLeastZero(input.vmp);
	const imp = atLeastZero(input.imp);
	const voc = atLeastZero(input.voc);
	const isc = atLeastZero(input.isc);
	const count = Math.max(1, Math.round(toNumber(input.count, 1)));
	const series = Math.min(count, Math.max(1, Math.round(toNumber(input.series, 1))));
	const systemVoltage = toNumber(input.systemVoltage, 12);
	const brand = input.brand ?? 'generic';
	const cableLengthM = Math.max(toNumber(input.cableLengthM, DEFAULT_SOLAR_RUN_M), 0);
	const allowedVoltageDrop = Math.max(toNumber(input.allowedVoltageDrop, DEFAULT_DROP), 0) || DEFAULT_DROP;
	const configs = factorPairs(count);
	const installationStandard = input.installationStandard ?? DEFAULT_STANDARD;
	const standard = standardProfile(installationStandard);

	const guide = guideSolarArray({
		panelWatts,
		vmp,
		imp,
		voc,
		isc,
		count,
		series,
		systemVoltage,
		siteMinTempC: input.siteMinTempC === undefined ? DEFAULT_SITE_MIN_TEMP_C : toNumber(input.siteMinTempC, DEFAULT_SITE_MIN_TEMP_C),
		temperatureRating: standard.defaultTempRating,
		ambientC: standard.defaultAmbientC,
		lengthM: cableLengthM,
		allowedVoltageDrop,
		installationStandard,
		preferredUnit: input.wireUnit ?? 'mm2',
		splits: configs.map((config) => config.series)
	});
	const { coldVoc, totalIsc, requiredChargeCurrent } = guide;
	const requiredPvVoltage = Math.ceil(coldVoc);

	const available = (brand === 'generic' ? MPPT_LADDER : MPPT_LADDER.filter((mppt) => mppt.brand === brand)).filter((mppt) =>
		mppt.batteryVoltages.includes(systemVoltage)
	);
	const fits = available.filter((mppt) => mppt.maxPvVoltage >= requiredPvVoltage && mppt.maxPvShortCircuitCurrent >= totalIsc);
	const fitsCharge = fits.filter((mppt) => mppt.maxChargeCurrent >= requiredChargeCurrent);
	const clips = fits.filter((mppt) => mppt.maxChargeCurrent < requiredChargeCurrent);
	const compatible = [...fitsCharge, ...clips];
	const smallness = (mppt: LadderMppt): number => mppt.maxChargeCurrent + mppt.maxPvVoltage / 10;

	const requiredStringVmp = minStringVmp(systemVoltage);
	const failLowPv = vmp * series < requiredStringVmp;
	const missingVoc = voc <= 0;
	const recommendedMppt =
		failLowPv || missingVoc
			? null
			: fitsCharge.length > 0
				? ([...fitsCharge].sort((a, b) => smallness(a) - smallness(b))[0] as LadderMppt)
				: clips.length > 0
					? ([...clips].sort((a, b) => b.maxChargeCurrent - a.maxChargeCurrent)[0] as LadderMppt)
					: null;
	const isClipped = recommendedMppt ? recommendedMppt.maxChargeCurrent < requiredChargeCurrent : false;

	const pvCable = cableLabel(guide.cable);
	return {
		numStrings: guide.parallelStrings,
		totalWatts: guide.totalWattage,
		chargingVoltage: guide.chargingVoltage,
		requiredChargeCurrent,
		arrayVmp: vmp * series,
		arrayImp: guide.totalImp,
		arrayVoc: guide.stringVoc,
		coldVocFactor: guide.coldVocFactor,
		coldVoc,
		totalIsc,
		requiredIscRating: ceilTenth(totalIsc),
		requiredIscAdvisory: ceilTenth(totalIsc * ISC_ADVISORY_FACTOR),
		pvDesignCurrent: ceilTenth(guide.pvDesignCurrent),
		requiredPvVoltage,
		pvCable,
		pvCableMm2: pvCable === NO_STANDARD_CABLE ? null : guide.cable.suggestedSize,
		pvCableDesignCurrent: guide.cableDesignCurrent,
		temperatureRating: standard.defaultTempRating,
		ambientC: standard.defaultAmbientC,
		pvCableRule: limitingRule(guide.cable),
		pvCableLengthM: cableLengthM,
		stringVmp: guide.stringVmp,
		pvVoltageDropPercent: guide.cable.voltageDropPercent,
		pvMcbRating: guide.arrayOcpd,
		pvMcbAtMax: guide.arrayOcpdAtMax,
		fuseNeeded: guide.stringFuseNeeded,
		fuseRating: guide.stringFuse,
		fuseAtMax: guide.stringFuseAtMax,
		missingVoc,
		configs: configs.map((config, index) => {
			const split = guide.splits[index] as SolarSplit;
			return {
				...config,
				stringVoc: split.stringVoc,
				coldVoc: split.coldVoc,
				stringIsc: split.stringIsc,
				viable:
					vmp * config.series >= requiredStringVmp &&
					available.some((mppt) => mppt.maxPvVoltage >= split.coldVoc && mppt.maxPvShortCircuitCurrent >= split.stringIsc)
			};
		}),
		compatibleModels: failLowPv || missingVoc ? [] : compatible.slice(0, 5),
		minStringVmp: requiredStringVmp,
		failLowPv,
		recommendedMppt,
		isClipped,
		clippedWatts: isClipped && recommendedMppt ? recommendedMppt.maxChargeCurrent * guide.chargingVoltage : null,
		failVoltage: !recommendedMppt && !missingVoc && available.filter((mppt) => mppt.maxPvVoltage >= requiredPvVoltage).length === 0,
		failCurrent: false,
		failIsc: !recommendedMppt && available.filter((mppt) => mppt.maxPvShortCircuitCurrent >= totalIsc).length === 0
	};
}

interface SolarSplit {
	stringVoc: number;
	coldVoc: number;
	stringIsc: number;
}

export function solarChargeTime(input: {
	totalWatts?: unknown;
	batteryAh?: unknown;
	dodPercent?: unknown;
	sunHours?: unknown;
	systemVoltage?: unknown;
	maxChargeAmps?: unknown;
}) {
	const totalWatts = atLeastZero(input.totalWatts);
	const batteryAh = atLeastZero(input.batteryAh);
	const dodPercent = atLeastZero(input.dodPercent);
	const sunHours = atLeastZero(input.sunHours);
	const chargingVoltage = chargingVoltageFor(toNumber(input.systemVoltage, 12));
	const usableAh = (batteryAh * dodPercent) / 100;
	const effectiveWatts = totalWatts * SOLAR_CHARGE_FACTOR;
	const chargeLimit = toNumber(input.maxChargeAmps, Number.POSITIVE_INFINITY) || Number.POSITIVE_INFINITY;
	const chargeAmps = Math.min(effectiveWatts / chargingVoltage, chargeLimit);
	const ahPerDay = chargeAmps * sunHours;
	return {
		chargingVoltage,
		usableAh,
		effectiveWatts,
		chargeAmps,
		hoursToFull: usableAh / chargeAmps,
		ahPerDay,
		percentPerDay: usableAh > 0 ? Math.min((ahPerDay / usableAh) * 100, 100) : 0
	};
}
