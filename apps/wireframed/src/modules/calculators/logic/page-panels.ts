import notes from '../page-notes.json';
import { chargingVoltageFor, SOLAR_FACTOR } from './energy-budget';

type NoteKey = keyof typeof notes;
const text = (key: NoteKey): string => notes[key] as string;
const counted = (key: NoteKey, count: number): string => (notes[key] as { other: string }).other.replace('{count}', String(count));

/** What one use takes from the bank. */
const USES: { label: NoteKey; note: NoteKey; unit: NoteKey; wh: number }[] = [
	{ label: 'capacity.fridge', note: 'capacity.fridgeNote', unit: 'capacity.days', wh: 400 },
	{ label: 'capacity.laptop', note: 'capacity.laptopNote', unit: 'capacity.times', wh: 65 },
	{ label: 'capacity.phone', note: 'capacity.phoneNote', unit: 'capacity.times', wh: 15 },
	{ label: 'capacity.lights', note: 'capacity.lightsNote', unit: 'capacity.nights', wh: 30 * 5 },
	{ label: 'capacity.boil', note: 'capacity.boilNote', unit: 'capacity.times', wh: 100 },
	{ label: 'capacity.movie', note: 'capacity.movieNote', unit: 'capacity.movies', wh: 40 * 2 },
	{ label: 'capacity.heater', note: 'capacity.heaterNote', unit: 'capacity.hours', wh: 25 },
	{ label: 'capacity.pump', note: 'capacity.pumpNote', unit: 'capacity.hours', wh: 60 }
];

export interface CapacityRow {
	label: string;
	note: string;
	result: string;
}

export function capacityRows(usableWh: number): CapacityRow[] {
	return USES.map((use) => ({ label: text(use.label), note: text(use.note), result: counted(use.unit, Math.floor(usableWh / use.wh)) }));
}

export const capacityTitle = (ah: number): string => text('capacity.title').replace('{ah}', String(Math.round(ah)));
export const capacityUsable = (usableWh: number): string => text('capacity.usable').replace('{kwh}', String(Number((usableWh / 1000).toFixed(1))));
export const capacityFootnote = (usableWh: number, dod: number): string => text('capacity.footnote').replace('{wh}', String(Math.round(usableWh))).replace('{dod}', String(dod));

export const chargingTitle = text('charging.title');
export const chargingRange = (ah: number): string => text('charging.range').replace('{ah}', String(Math.round(ah)));
export const chargingFootnote = text('charging.footnote');

const SUN_HOURS_A_DAY = 5;
/** The sizes the Design Questions recommend for a bank. */
const MAINS_C = 0.15;
const dcdcFor = (bankAh: number): number => (bankAh <= 200 ? 30 : 50);
const SOLAR_W_PER_12V_AH = 2;
const SOLAR_STEP_W = 100;

export interface ChargingBank {
	ah: number;
	voltage: number;
	isLithium: boolean;
	/** The most the batteries take, which caps every source. */
	maxChargeA: number;
}

export interface ChargingRow {
	id: 'mains' | 'dcdc' | 'solar';
	label: string;
	size: string;
	amps: number;
	hours: number;
	time: string;
}

/** From the usable floor to full: full current to the knee, then the taper takes longer. */
export function hoursToFull(bank: Pick<ChargingBank, 'ah' | 'isLithium' | 'maxChargeA'>, amps: number): number {
	const floor = bank.isLithium ? 0.2 : 0.5;
	const knee = bank.isLithium ? 0.95 : 0.8;
	const taper = bank.isLithium ? 1.2 : 2;
	const rate = Math.min(amps, bank.maxChargeA);
	if (!(rate > 0)) return Number.POSITIVE_INFINITY;
	return (bank.ah * (knee - floor)) / rate + ((bank.ah * (1 - knee)) / rate) * taper;
}

const hoursText = (hours: number): string => (hours < 10 ? `${Number(hours.toFixed(1))} h` : `${Math.round(hours)} h`);

export function chargingRows(bank: ChargingBank): ChargingRow[] {
	const mains = Math.max(10, Math.round(bank.ah * MAINS_C));
	const dcdc = dcdcFor(bank.ah);
	const scale = bank.voltage / 12;
	const solarW = Math.max(SOLAR_STEP_W, Math.ceil((bank.ah * scale * SOLAR_W_PER_12V_AH) / SOLAR_STEP_W) * SOLAR_STEP_W);
	const solarA = (solarW * SOLAR_FACTOR) / chargingVoltageFor(bank.voltage);
	const solarHours = hoursToFull(bank, solarA);
	return [
		{ id: 'mains', label: 'Mains charger', size: `${mains} A`, amps: mains, hours: hoursToFull(bank, mains), time: hoursText(hoursToFull(bank, mains)) },
		{ id: 'dcdc', label: 'Alternator, DC-DC charger', size: `${dcdc} A`, amps: dcdc, hours: hoursToFull(bank, dcdc), time: `${hoursText(hoursToFull(bank, dcdc))} driving` },
		{ id: 'solar', label: 'Solar', size: `${solarW} W`, amps: Number(solarA.toFixed(1)), hours: solarHours, time: `${Number((solarHours / SUN_HOURS_A_DAY).toFixed(1))} days at ${SUN_HOURS_A_DAY} sun hours` }
	];
}

/** Which safety notes each page carries, by what each note is about. */
const SAFETY: Record<string, NoteKey[]> = {
	'solar-array-sizer': ['safety.solar.live', 'safety.solar.maxVoltage'],
	'inverter-sizer': ['safety.mains', 'safety.lithium'],
	'battery-bank-builder': ['safety.lithium', 'safety.bank.matched'],
	'dc-dc-charger-sizer': ['safety.dcdc.vehicle', 'safety.lithium'],
	'shore-power-calculator': ['safety.mains', 'safety.shore.lead'],
	'energy-budget': ['safety.energy.estimates'],
	'wire-size': ['safety.wireSize.crimp'],
	'fuse-size': ['safety.fuseSize.cable', 'safety.lithium'],
	'awg-mm2-converter': ['safety.awg.reference'],
	'battery-soc': ['safety.soc.voltage']
};

export const safetyNotesFor = (slug: string): string[] => (SAFETY[slug] ?? []).map(text);

const RELATED: Record<string, string[]> = {
	'solar-array-sizer': ['battery-bank-builder', 'energy-budget', 'wire-size'],
	'inverter-sizer': ['battery-bank-builder', 'wire-size', 'fuse-size'],
	'battery-bank-builder': ['energy-budget', 'solar-array-sizer', 'inverter-sizer'],
	'dc-dc-charger-sizer': ['battery-bank-builder', 'shore-power-calculator', 'wire-size'],
	'shore-power-calculator': ['battery-bank-builder', 'dc-dc-charger-sizer', 'energy-budget'],
	'energy-budget': ['battery-bank-builder', 'solar-array-sizer', 'inverter-sizer'],
	'wire-size': ['fuse-size', 'awg-mm2-converter', 'inverter-sizer'],
	'fuse-size': ['wire-size', 'awg-mm2-converter', 'inverter-sizer'],
	'awg-mm2-converter': ['wire-size', 'fuse-size', 'battery-soc'],
	'battery-soc': ['battery-bank-builder', 'energy-budget', 'awg-mm2-converter']
};

export const relatedSlugsFor = (slug: string): string[] => RELATED[slug] ?? [];
export const relatedTitle = text('related.title');
export const relatedOpen = text('related.open');
