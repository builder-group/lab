import { atLeastZero, positiveOr, toNumber } from './number';
import tables from './planning-tables.json';

export const CHARGER_EFFICIENCY = tables.shore.chargerEfficiency;
export const HOOKUPS = tables.shore.hookups;
export const SHORE_CHEMISTRIES = tables.shore.chemistries;

const OVERNIGHT_HOURS = 10;
const BULK_UP_TO = 0.8;
const CUSTOM_CHARGER = 'custom';
const FIRST_CHEMISTRY = SHORE_CHEMISTRIES[0] as (typeof SHORE_CHEMISTRIES)[number];

export interface ShoreInput {
	chemistry?: string;
	batteryAh?: unknown;
	chargerAmps?: unknown;
	startSocPercent?: unknown;
	batteryVoltage?: unknown;
	mainsVolts?: unknown;
	hookupLimitA?: unknown;
	chargerId?: string;
}

export function shoreCharge(input: ShoreInput) {
	const chemistry = SHORE_CHEMISTRIES.find((candidate) => candidate.id === input.chemistry) ?? FIRST_CHEMISTRY;
	const batteryAh = atLeastZero(input.batteryAh);
	const chargerAmps = atLeastZero(input.chargerAmps);
	const startSocPercent = Math.min(Math.max(toNumber(input.startSocPercent), 0), 100);
	const batteryVoltage = positiveOr(input.batteryVoltage, 12);
	const maxSafeChargeAmps = batteryAh * chemistry.maxChargeC;
	const effectiveChargeAmps = Math.min(chargerAmps, maxSafeChargeAmps);
	const startAh = (batteryAh * startSocPercent) / 100;
	const ahToCharge = (batteryAh * (100 - startSocPercent)) / 100;
	const bulkAh = Math.max(batteryAh * BULK_UP_TO - startAh, 0);
	const absorptionAh = Math.max(ahToCharge - bulkAh, 0);
	const bulkHours = effectiveChargeAmps > 0 ? bulkAh / effectiveChargeAmps : 0;
	const absorptionHours = effectiveChargeAmps > 0 ? (absorptionAh / effectiveChargeAmps) * chemistry.absorptionFactor : 0;
	const totalHours = bulkHours + absorptionHours;
	const chargingVoltage = batteryVoltage === 24 ? chemistry.chargingVoltage24 : chemistry.chargingVoltage12 * (batteryVoltage / 12);
	const dcWatts = effectiveChargeAmps * chargingVoltage;
	const acWatts = dcWatts / CHARGER_EFFICIENCY;
	const mainsVolts = positiveOr(input.mainsVolts, 230);
	const hookupLimitA = positiveOr(input.hookupLimitA, 16);
	const acAmps = acWatts / mainsVolts;
	const preset = tables.shore.chargerPresets.find((candidate) => candidate.id === input.chargerId);
	const isPreset = preset && preset.id !== CUSTOM_CHARGER;
	const absorptionRate = effectiveChargeAmps / chemistry.absorptionFactor;
	const overnightAh =
		effectiveChargeAmps <= 0
			? 0
			: OVERNIGHT_HOURS <= bulkHours
				? effectiveChargeAmps * OVERNIGHT_HOURS
				: bulkAh + Math.min(absorptionAh, (OVERNIGHT_HOURS - bulkHours) * absorptionRate);
	const overnightPercent = batteryAh > 0 ? Math.min((overnightAh / batteryAh) * 100, 100) : 0;
	const overnightReachesFull = totalHours > 0 && totalHours <= OVERNIGHT_HOURS;
	const exceedsHookup = acAmps > hookupLimitA;
	return {
		maxSafeChargeAmps,
		effectiveChargeAmps,
		isChargeRateLimited: chargerAmps > maxSafeChargeAmps,
		usableAh: (batteryAh * chemistry.dod) / 100,
		startAh,
		ahToCharge,
		bulkAh,
		absorptionAh,
		bulkHours,
		absorptionHours,
		totalHours,
		chargingVoltage,
		dcWatts,
		acWatts,
		acAmps,
		exceedsHookup,
		exceeds16A: exceedsHookup,
		mainsVolts,
		hookupLimitA,
		isOversized: isPreset ? chargerAmps > maxSafeChargeAmps : false,
		isUndersized: isPreset ? preset.maxBankAh < batteryAh : false,
		overnightAh,
		overnightPercent,
		overnightReachesFull,
		overnightSoc: overnightReachesFull ? 100 : Math.min(startSocPercent + overnightPercent, 100)
	};
}
