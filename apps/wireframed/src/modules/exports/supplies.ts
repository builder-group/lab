import type { Money, PaletteEntry } from '@/modules/catalog';
import { estimateConsumableLines, type ConsumableLine } from '@/modules/costs/estimate';
import pricing from '@/modules/costs/pricing.json';
import type { DiagramDoc } from '@/modules/diagram/types';
import { supplyCables, supplyItems, type SupplyCable } from './materials';
import currencies from './supply-currencies.json';
import data from './schedule-data.json';

// The supplies list.

export type SupplySection = 'components' | 'dcAppliances' | 'acAppliances' | 'fusesBreakers' | 'wires' | 'consumables';

export interface SupplyOptions {
	sections: Record<SupplySection, boolean>;
	showPrices: boolean;
	/** One of `SUPPLY_CURRENCIES`. GBP, USD and EUR are researched; the rest are converted from EUR. */
	currency: string;
	unitSystem: 'metric' | 'imperial';
}

export interface SupplyCurrency {
	code: string;
	iso: string;
	label: string;
	common: boolean;
	digits: number;
	rate: number | null;
	rateNote: string | null;
}

export const SUPPLY_CURRENCIES = currencies.currencies as SupplyCurrency[];
export const DEFAULT_SUPPLY_OPTIONS = currencies.defaults as SupplyOptions;
export const SUPPLY_SECTIONS: { key: SupplySection; label: string; hint?: string }[] = [
	{ key: 'components', label: 'Components', hint: 'Batteries, chargers, solar, inverters, distribution, monitoring, etc.' },
	{ key: 'dcAppliances', label: 'DC Appliances', hint: 'DC loads, outlets and switches.' },
	{ key: 'acAppliances', label: 'AC Appliances', hint: 'Mains-powered loads.' },
	{ key: 'fusesBreakers', label: 'Fuses, Breakers & Isolators' },
	{ key: 'wires', label: 'Wires' },
	{ key: 'consumables', label: 'Consumables', hint: 'Lugs, terminals, heat shrink, etc.' }
];

const PREFS_KEY = 'wireframe-supplies-csv-v1';

export function loadSupplyOptions(fallbackCurrency: string): SupplyOptions {
	const base: SupplyOptions = { ...DEFAULT_SUPPLY_OPTIONS, currency: fallbackCurrency };
	try {
		const stored = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<SupplyOptions> | null;
		if (!stored) return base;
		const isKnown = SUPPLY_CURRENCIES.some((currency) => currency.code === stored.currency);
		return {
			...base,
			sections: { ...base.sections, ...stored.sections },
			showPrices: stored.showPrices ?? base.showPrices,
			...(isKnown && stored.currency ? { currency: stored.currency } : {})
		};
	} catch {
		return base;
	}
}

export function saveSupplyOptions(options: SupplyOptions): void {
	try {
		window.localStorage.setItem(PREFS_KEY, JSON.stringify(options));
	} catch {
		// Used for this export only if it can't be stored.
	}
}

const currencyOf = (code: string): SupplyCurrency => SUPPLY_CURRENCIES.find((currency) => currency.code === code) ?? (SUPPLY_CURRENCIES[0] as SupplyCurrency);

/** A price in any currency. Only GBP, USD and EUR have their own figures. */
export function supplyAmount(price: Money | null | undefined, code: string): number {
	if (!price) return 0;
	if (code === 'gbp' || code === 'usd' || code === 'eur') return price[code];
	return price.eur * (currencyOf(code).rate ?? 1);
}

const cell = (text: string): string => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
const row = (cells: string[]): string => cells.join(',');

const WIRE_NAMES: Record<string, string> = {
	'DC+': 'DC Positive',
	'DC-': 'DC Negative',
	L: 'AC Live',
	L1: 'AC Live (L1)',
	L2: 'AC Live (L2)',
	L3: 'AC Live (L3)',
	N: 'AC Neutral',
	EARTH: 'Earth',
	SIG: 'Signal'
};
const CABLE_NAMES = data.cableNames as Record<string, string>;
const wireName = (line: SupplyCable): string => (line.solar ? (line.cable === 'DC-' ? 'Solar Negative' : 'Solar Positive') : (WIRE_NAMES[line.cable] ?? CABLE_NAMES[line.cable] ?? line.cable));

const CONSUMABLE_NAMES: Record<string, string> = { lug: 'Lug Terminals', ring: 'Ring Terminals', spade: 'Spade Terminals', fork: 'Fork Terminals', ferrule: 'Ferrule Terminals', butt: 'Butt Connectors', bullet: 'Bullet Terminals', other: 'Other Terminals' };
const consumableName = (line: ConsumableLine): string => (line.kind === 'heatshrink' ? 'Heat Shrink' : (CONSUMABLE_NAMES[line.connectorType ?? ''] ?? line.label.replace(/terminals$/, 'Terminals')));

function cablePrice(metres: number, size: string, code: string): number {
	const area = Number.parseFloat(size.replace(/mm²|mm2/i, '').trim());
	if (!Number.isFinite(area)) return 0;
	const sizes = Object.keys(pricing.cablePerMetre);
	const nearest = sizes.reduce((best, candidate) => (Math.abs(Number.parseFloat(candidate) - area) < Math.abs(Number.parseFloat(best) - area) ? candidate : best), '2.5');
	return supplyAmount(pricing.cablePerMetre[nearest as keyof typeof pricing.cablePerMetre], code) * Math.max(metres, 0);
}

const METRES_PER: Record<string, number> = { m: 1, cm: 0.01, ft: 0.3048, in: 0.0254 };
const DC_APPLIANCES = new Set(['dc-appliances', 'dc-outlets']);
const AC_APPLIANCES = new Set(['ac-loads']);

/** The whole file. Lines end in a plain newline. */
export function buildSuppliesCsv(doc: DiagramDoc, palette: PaletteEntry[], projectName: string, options: SupplyOptions, generatedAt: Date = new Date()): string {
	const { sections, showPrices, currency } = options;
	const iso = currencyOf(currency).iso;
	const digits = currencyOf(currency).digits;
	const money = (value: number | null): string => (value === null || !Number.isFinite(value) || value <= 0 ? '' : value.toFixed(digits));

	const items = supplyItems(doc, palette);
	const components = items.filter((item) => item.category !== 'fuses-breakers' && !DC_APPLIANCES.has(item.category) && !AC_APPLIANCES.has(item.category));
	const dcAppliances = items.filter((item) => DC_APPLIANCES.has(item.category));
	const acAppliances = items.filter((item) => AC_APPLIANCES.has(item.category));
	const fuses = items.filter((item) => item.category === 'fuses-breakers');
	const cables = supplyCables(doc, options.unitSystem === 'imperial');
	const consumables = estimateConsumableLines(doc, options.unitSystem === 'imperial');

	const lines: string[] = [`Supplies List - ${cell(projectName)}`, `Generated: ${generatedAt.toLocaleDateString()}`];
	if (showPrices) lines.push(`Prices in: ${iso} (estimated)`);
	const note = showPrices ? currencyOf(currency).rateNote : null;
	if (note) lines.push(cell(`Converted from EUR at ${note}`));
	lines.push('');

	let total = 0;
	let quantityTotal = 0;
	let uniqueItems = 0;
	const addItems = (title: string, group: typeof items) => {
		if (group.length === 0) return;
		lines.push(title);
		lines.push(row(['Item', 'Brand', 'Quantity', 'Properties', ...(showPrices ? [`Unit Price (${iso})`, `Line Total (${iso})`] : [])].map(cell)));
		for (const item of group) {
			const cells = [cell(item.label), cell(item.brand), String(item.quantity), cell(item.properties || '-')];
			if (showPrices) {
				const unit = item.unitPrice ? supplyAmount(item.unitPrice, currency) : null;
				const line = unit === null ? null : unit * item.quantity;
				if (line !== null) total += line;
				cells.push(money(unit), money(line));
			}
			lines.push(row(cells));
		}
		lines.push('');
		uniqueItems += group.length;
		quantityTotal += group.reduce((sum, item) => sum + item.quantity, 0);
	};
	if (sections.components) addItems('COMPONENTS', components);
	if (sections.dcAppliances) addItems('DC APPLIANCES', dcAppliances);
	if (sections.acAppliances) addItems('AC APPLIANCES', acAppliances);
	if (sections.fusesBreakers) addItems('FUSES, BREAKERS & ISOLATORS', fuses);

	let wireConnections = 0;
	if (sections.wires && cables.length > 0) {
		let subtotal = 0;
		lines.push('WIRE REQUIREMENTS');
		lines.push(row(['Wire Type', 'Wire Size', 'Runs', 'Total Length', ...(showPrices ? [`Estimated Cost (${iso})`] : [])].map(cell)));
		for (const line of cables) {
			const cells = [cell(wireName(line)), cell(line.size), String(line.wireCount), cell(line.totalLength > 0 ? `${line.totalLength} ${line.lengthUnit}` : 'Not specified')];
			if (showPrices) {
				const metres = line.totalLength * (METRES_PER[line.lengthUnit] ?? 0);
				const cost = line.size === 'Supplied' ? 0 : cablePrice(metres, line.size, currency);
				subtotal += cost;
				cells.push(money(cost));
			}
			lines.push(row(cells));
			wireConnections += line.wireCount;
		}
		if (showPrices) lines.push(row(['', '', '', 'Wire Subtotal', money(subtotal)]));
		lines.push('');
		total += subtotal;
	}

	let consumableCount = 0;
	if (sections.consumables && consumables.length > 0) {
		let subtotal = 0;
		lines.push('CONSUMABLES (ESTIMATED)');
		lines.push(row(['Item', 'Description', 'Quantity', ...(showPrices ? [`Unit Price (${iso})`, `Line Total (${iso})`] : [])].map(cell)));
		for (const line of consumables) {
			const cells = [cell(consumableName(line)), cell(line.description), String(line.quantity)];
			if (showPrices) {
				const unit = supplyAmount(line.kind === 'connector' ? pricing.connector : pricing.heatshrink, currency);
				const lineTotal = unit * line.quantity;
				subtotal += lineTotal;
				cells.push(money(unit), money(lineTotal));
			}
			lines.push(row(cells));
			consumableCount += line.quantity;
		}
		if (showPrices && subtotal > 0) lines.push(row(['', '', 'Consumables Subtotal', '', money(subtotal)]));
		lines.push('');
		total += subtotal;
	}

	lines.push('SUMMARY');
	lines.push(row(['Total Unique Items', String(uniqueItems)]));
	lines.push(row(['Total Quantity', String(quantityTotal)]));
	if (sections.wires) lines.push(row(['Total Wire Connections', String(wireConnections)]));
	if (sections.consumables) lines.push(row(['Total Consumables', String(consumableCount)]));
	if (showPrices) {
		lines.push(row([`Estimated Total (${iso})`, money(total)]));
		lines.push(row(['Note', 'Prices are estimates only — verify with your supplier']));
	}
	return lines.join('\n');
}
