import data from '../product-picks.json';

interface BaseProduct {
	brand: string;
	componentId: string;
	modelId: string;
	name: string;
}

export interface MpptProduct extends BaseProduct {
	maxPvVoltage: number;
	maxChargeCurrent: number;
	maxPvShortCircuitCurrent?: number | null;
	maxPvPowerW?: number | null;
	batteryVoltages: number[];
	variants?: Record<string, string>;
}

export interface DcDcProduct extends BaseProduct {
	chargeCurrent: number;
	inputVoltages: number[];
	outputVoltages: number[];
	solarInput?: boolean;
	isolated?: boolean;
}

export interface InverterProduct extends BaseProduct {
	continuousW: number;
	dcVoltage: number;
	acVoltage: number;
	chargeCurrent?: number | null;
}

export interface ChargerProduct extends BaseProduct {
	chargeCurrent: number;
	batteryVoltages: number[];
	acVoltage: number | 'universal' | null;
	outputs?: number;
}

export interface BatteryProduct extends BaseProduct {
	voltage: number;
	bankVoltage: number;
	capacityAh: number;
	chemistry: string;
	maxContinuousDischargeA?: number;
}

const MPPTS = data.mppts as MpptProduct[];
const DCDC_CHARGERS = data.dcdc as DcDcProduct[];
const INVERTERS = data.inverters as InverterProduct[];
const CHARGERS = data.chargers as ChargerProduct[];
const BATTERIES = data.batteries as BatteryProduct[];
const BRAND_LABELS: Record<string, string> = data.brandLabels;

const EPSILON = 1e-9;
const SHORTLIST_SIZE = 4;

export interface RankedPick<T extends BaseProduct = BaseProduct> {
	entry: T;
	modelId: string;
	headline: string;
	note?: string;
	best?: boolean;
}

export const pickKey = (pick: RankedPick): string => `${pick.entry.componentId}:${pick.modelId}`;

export function brandLabel(brand: string): string {
	return BRAND_LABELS[brand] ?? brand.charAt(0).toUpperCase() + brand.slice(1);
}

/** With every brand showing, the best of each; with one brand, its best few. */
export function shortlist<T extends BaseProduct>(ranked: RankedPick<T>[], brand: string, size = SHORTLIST_SIZE): RankedPick<T>[] {
	if (brand !== 'all') return ranked.filter((pick) => pick.entry.brand === brand).slice(0, size);
	const seen = new Set<string>();
	const list: RankedPick<T>[] = [];
	for (const pick of ranked) {
		if (seen.has(pick.entry.brand)) continue;
		seen.add(pick.entry.brand);
		list.push(pick);
		if (list.length >= size) break;
	}
	return list;
}

export function brandCounts(ranked: RankedPick[]): { brand: string; count: number }[] {
	const counts = new Map<string, number>();
	for (const pick of ranked) counts.set(pick.entry.brand, (counts.get(pick.entry.brand) ?? 0) + 1);
	return [...counts.entries()]
		.map(([brand, count]) => ({ brand, count }))
		.sort((a, b) => b.count - a.count || brandLabel(a.brand).localeCompare(brandLabel(b.brand)));
}

/** The picks on show, with a chosen pick kept visible even when it isn't in the shortlist. */
export function visiblePicks<T extends BaseProduct>(ranked: RankedPick<T>[], brand: string, selectedKey: string | null): RankedPick<T>[] {
	const list = shortlist(ranked, brand);
	const chosen = ranked.find((pick) => pickKey(pick) === selectedKey && (brand === 'all' || pick.entry.brand === brand));
	if (!chosen || list.some((pick) => pickKey(pick) === selectedKey)) return list;
	const sameBrand = list.findIndex((pick) => pick.entry.brand === chosen.entry.brand);
	return sameBrand >= 0 ? list.map((pick, index) => (index === sameBrand ? chosen : pick)) : [...list.slice(0, -1), chosen];
}

function markBest<T extends BaseProduct>(ranked: RankedPick<T>[]): RankedPick<T>[] {
	return ranked.map((pick, index) => (index === 0 ? { ...pick, best: true } : pick));
}

const noteIf = (note: string | undefined): { note?: string } => (note ? { note } : {});
const mainsFamily = (volts: number): number => (volts >= 200 ? 230 : 120);
const watts = (value: number): string => `${value.toLocaleString('en-GB')} W`;

export function rankMppts(input: { bankVoltage: number; requiredPvVoltage: number; totalIsc: number; arrayW: number; requiredChargeA: number }): RankedPick<MpptProduct>[] {
	const { bankVoltage, requiredPvVoltage, totalIsc, arrayW, requiredChargeA } = input;
	const fits = MPPTS.filter(
		(mppt) =>
			mppt.batteryVoltages.includes(bankVoltage) &&
			mppt.maxPvVoltage >= requiredPvVoltage &&
			(mppt.maxPvShortCircuitCurrent != null ? mppt.maxPvShortCircuitCurrent >= totalIsc : mppt.maxPvPowerW != null && mppt.maxPvPowerW >= arrayW)
	);
	const size = (mppt: MpptProduct): number => mppt.maxChargeCurrent + mppt.maxPvVoltage / 10;
	const enough = fits.filter((mppt) => mppt.maxChargeCurrent >= requiredChargeA).sort((a, b) => size(a) - size(b));
	const clipping = fits.filter((mppt) => mppt.maxChargeCurrent < requiredChargeA).sort((a, b) => b.maxChargeCurrent - a.maxChargeCurrent);
	return markBest(
		[...enough, ...clipping].map((mppt) => ({
			entry: mppt,
			modelId: mppt.variants?.[bankVoltage] ?? mppt.modelId,
			headline: `${mppt.maxPvVoltage} V / ${mppt.maxChargeCurrent} A`,
			...noteIf(mppt.maxChargeCurrent < requiredChargeA ? 'Clips at its charge current' : undefined)
		}))
	);
}

export function rankDcDcChargers(input: { bankVoltage: number; vehicleVoltage?: number; targetA: number; maxA: number }): RankedPick<DcDcProduct>[] {
	const { bankVoltage, vehicleVoltage = 12, targetA, maxA } = input;
	const fits = DCDC_CHARGERS.filter(
		(charger) => charger.outputVoltages.includes(bankVoltage) && charger.inputVoltages.includes(vehicleVoltage) && charger.chargeCurrent <= maxA + EPSILON
	).sort((a, b) => Math.abs(a.chargeCurrent - targetA) - Math.abs(b.chargeCurrent - targetA) || a.chargeCurrent - b.chargeCurrent);
	return markBest(
		fits.map((charger) => ({
			entry: charger,
			modelId: charger.modelId,
			headline: `${charger.chargeCurrent} A`,
			...noteIf([charger.solarInput ? 'Solar input too' : null, charger.isolated ? 'Isolated' : null].filter(Boolean).join(' · ') || undefined)
		}))
	);
}

export function rankInverters(input: { bankVoltage: number; mainsVolts: number; neededW: number }): RankedPick<InverterProduct>[] {
	const { bankVoltage, mainsVolts, neededW } = input;
	const mains = mainsFamily(mainsVolts);
	const fits = INVERTERS.filter((inverter) => inverter.dcVoltage === bankVoltage && inverter.acVoltage === mains && inverter.continuousW >= neededW).sort(
		(a, b) => a.continuousW - b.continuousW || (a.chargeCurrent ?? 0) - (b.chargeCurrent ?? 0)
	);
	return markBest(
		fits.map((inverter) => ({
			entry: inverter,
			modelId: inverter.modelId,
			headline: watts(inverter.continuousW),
			...noteIf(inverter.chargeCurrent ? `Inverter/charger · ${inverter.chargeCurrent} A charger` : undefined)
		}))
	);
}

function rankPlainChargers(input: { bankVoltage: number; mainsVolts: number; idealA: number; maxA: number }): RankedPick<ChargerProduct>[] {
	const { bankVoltage, mainsVolts, idealA, maxA } = input;
	const mains = mainsFamily(mainsVolts);
	const fits = CHARGERS.filter(
		(charger) =>
			charger.batteryVoltages.includes(bankVoltage) &&
			charger.chargeCurrent <= maxA + EPSILON &&
			(charger.acVoltage === null || charger.acVoltage === 'universal' || charger.acVoltage === mains)
	).sort((a, b) => Math.abs(a.chargeCurrent - idealA) - Math.abs(b.chargeCurrent - idealA) || b.chargeCurrent - a.chargeCurrent);
	return markBest(
		fits.map((charger) => ({
			entry: charger,
			modelId: charger.modelId,
			headline: `${charger.chargeCurrent} A`,
			...noteIf(charger.acVoltage === null ? `Check it is the ${mains} V version` : charger.outputs && charger.outputs > 1 ? `${charger.outputs} outputs` : undefined)
		}))
	);
}

export type ShoreProduct = ChargerProduct | InverterProduct;

export function shoreProductAmps(entry: ShoreProduct): number {
	return 'continuousW' in entry ? (entry.chargeCurrent ?? 0) : entry.chargeCurrent;
}

export function rankShoreChargers(input: { bankVoltage: number; mainsVolts: number; idealA: number; maxA: number }): RankedPick<ShoreProduct>[] {
	const { bankVoltage, mainsVolts, idealA, maxA } = input;
	const mains = mainsFamily(mainsVolts);
	const plain: RankedPick<ShoreProduct>[] = rankPlainChargers(input).map((pick) => ({ ...pick, best: false }));
	const combis: RankedPick<ShoreProduct>[] = INVERTERS.filter(
		(inverter) => inverter.chargeCurrent != null && inverter.dcVoltage === bankVoltage && inverter.acVoltage === mains && inverter.chargeCurrent <= maxA + EPSILON
	).map((inverter) => ({
		entry: inverter,
		modelId: inverter.modelId,
		headline: `${inverter.chargeCurrent} A`,
		note: `Inverter/charger · ${watts(inverter.continuousW)}`
	}));
	const amps = (pick: RankedPick<ShoreProduct>): number => shoreProductAmps(pick.entry);
	return markBest(
		[...plain, ...combis].sort(
			(a, b) =>
				Math.abs(amps(a) - idealA) - Math.abs(amps(b) - idealA) ||
				Number('continuousW' in a.entry) - Number('continuousW' in b.entry) ||
				amps(b) - amps(a)
		)
	);
}

export function rankBatteries(input: { batteryVoltage: number; capacityAh: number; chemistry: string }): RankedPick<BatteryProduct>[] {
	const { batteryVoltage, capacityAh, chemistry } = input;
	const fits = BATTERIES.filter((battery) => battery.bankVoltage === batteryVoltage && battery.chemistry === chemistry).sort(
		(a, b) => Math.abs(a.capacityAh - capacityAh) - Math.abs(b.capacityAh - capacityAh) || b.capacityAh - a.capacityAh
	);
	return markBest(
		fits.map((battery) => ({
			entry: battery,
			modelId: battery.modelId,
			headline: `${battery.capacityAh} Ah`,
			...noteIf(battery.maxContinuousDischargeA ? `${battery.maxContinuousDischargeA} A continuous` : undefined)
		}))
	);
}
