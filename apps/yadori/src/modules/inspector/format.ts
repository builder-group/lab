import type { TCore } from '@/environment/core';

const CURRENCY_SYMBOLS: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', JPY: '¥' };
const SYMBOL_CURRENCIES: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY' };

export function currencySymbol(currency: string): string {
	return CURRENCY_SYMBOLS[currency] ?? currency;
}

export function formatNumber(value: number, maxFraction = 2): string {
	return value.toLocaleString('en-US', { maximumFractionDigits: maxFraction });
}

/** One format for every price: `€ 1,289.00` */
export function formatMoney(amount: number, currency: string): string {
	return `${currencySymbol(currency)} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** How a unit reads on screen. Spelled as the core spells it, so a fresh unit reads as itself. */
export function formatUnit(unit: string | null | undefined): string {
	switch (unit) {
		case null:
		case undefined:
			return '';
		case 'mm2':
			return 'mm²';
		case 'm2':
			return 'm²';
		case 'degC':
			return '°C';
		case 'mohm':
			return 'mΩ';
		case 'ohm':
			return 'Ω';
		case 'A2s':
			return 'A²s';
		default:
			return unit;
	}
}

export function formatQuantity(quantity: number, unit: TCore.StockUnit): string {
	const text = formatNumber(quantity);
	return unit === 'piece' ? text : `${text} ${formatUnit(unit)}`;
}

/** `nominalVoltage` becomes `Nominal voltage`, `fresh-water` becomes `Fresh water`, and `current24V` becomes `Current 24 V` */
export function humanise(id: string): string {
	const words = id
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/([a-z])(\d)/g, '$1 $2')
		.replace(/[-_/.]+/g, ' ')
		.trim()
		.toLowerCase()
		.replace(/(\d) (v|a|w)\b/g, (_, digit: string, unit: string) => `${digit} ${unit.toUpperCase()}`)
		.replace(/\b(ac|dc|pv|emc|bms|rcd|mcb)\b/g, (word) => word.toUpperCase());
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A sentence from data keeps its words and gets its units right, so `6 mm2` reads as `6 mm²` */
export function tidyText(text: string): string {
	return text.replace(/(\d) ?mm2\b/g, '$1 mm²').replace(/(\d) ?m2\b/g, '$1 m²').replace(/(\d) ?mohm\b/g, '$1 mΩ').replace(/(\d) ?degC\b/g, '$1 °C');
}

/** A name from a working, written for the core, as the start of a line */
export function sentenceCase(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A pack writes a category with capitals when it should read that way, such as `MPPT`. Otherwise it reads like an ID. */
export function categoryLabel(category: string): string {
	return /[A-Z]/.test(category) ? category : humanise(category);
}

/** Text that only says nothing is known, as a sheet or an agent may write it */
export function saysUnknown(text: string): boolean {
	return /^(unknow|unknown|n\/a|tbd|\?+|-+)$/i.test(text.trim());
}

export function formatFactValue(value: TCore.FactValue | null | undefined, unit?: string | null): string {
	if (value == null) {
		return 'unknown';
	}
	const unitText = formatUnit(unit);
	if (typeof value === 'number') {
		return unitText !== '' ? `${formatNumber(value, 3)} ${unitText}` : formatNumber(value, 3);
	}
	if (typeof value === 'boolean') {
		return value ? 'Yes' : 'No';
	}
	if (typeof value === 'string') {
		if (saysUnknown(value)) {
			return 'unknown';
		}
		return unitText !== '' ? `${tidyText(value)} ${unitText}` : tidyText(value);
	}
	if (Array.isArray(value)) {
		return value.map((item) => formatFactValue(item)).join(', ');
	}
	return Object.entries(value)
		.map(([key, item]) => `${humanise(key)} ${formatFactValue(item)}`)
		.join(', ');
}

/**
 * A worked-out figure to what it can mean, from what its unit is measured in. Volts, percents and pressures keep a decimal, as
 * 12.8 V and 13 V are different. The rest lose theirs from 10 up, so `53.117 A` reads `53 A`. A figure from a data sheet stays as
 * printed, in `formatFactValue`.
 */
export function roundFigure(value: number, unit: string | null | undefined): number {
	const size = Math.abs(value);
	const keepsOneDecimal = unit === 'V' || unit === '%' || unit === 'bar';
	const digits = size >= 100 ? 0 : size >= 10 ? (keepsOneDecimal ? 1 : 0) : size >= 1 ? 1 : 2;
	return Number(value.toFixed(digits));
}

const UNITS_IN_WORDS = 'A|V|W|Wh|Ah|mm²|mm2|m|mm|bar|L\\/min|L|kg|%|°C';
const FIGURE_IN_WORDS = new RegExp(`(\\d+\\.\\d+)( ?)(${UNITS_IN_WORDS})(?![\\w²/])`, 'g');

/** A sentence from the core with its figures rounded by `roundFigure`, so a person isn't read three decimals of an estimate */
export function roundFiguresInText(text: string): string {
	return tidyText(text).replace(FIGURE_IN_WORDS, (_, figure: string, space: string, unit: string) => `${formatNumber(roundFigure(Number(figure), unit), 2)}${space}${formatUnit(unit)}`);
}

export function formatWorkingValue(value: TCore.WorkingValue | null | undefined): string {
	if (value == null) {
		return 'unknown';
	}
	return typeof value.value === 'number' ? formatFactValue(roundFigure(value.value, value.unit), value.unit) : formatFactValue(value.value, value.unit);
}

/** The same value at the precision it was worked out to, for where a person has asked to see the working */
export function formatWorkingExact(value: TCore.WorkingValue | null | undefined): string {
	return value != null ? formatFactValue(typeof value.value === 'number' ? Number(value.value.toFixed(2)) : value.value, value.unit) : 'unknown';
}

export function formatMetres(metres: number): string {
	return `${formatNumber(metres, 1)} m`;
}

/** The size of a part's body as far as it is known, or null when width or height is unknown */
export function formatSize(body: TCore.Body | null): string | null {
	if (body?.width == null || body.height == null) {
		return null;
	}
	const parts = [body.width.value, body.height.value, ...(body.depth != null ? [body.depth.value] : [])];
	return `${parts.map((part) => formatNumber(part, 1)).join(' × ')} mm`;
}

/**
 * Reads a typed number, in either decimal style. With `isMoney`, `1.289` means one thousand two hundred and eighty-nine,
 * because a price never has three decimals.
 */
export function parseNumberInput(text: string, isMoney = false): number | null {
	const cleaned = text.replace(/[\s\u00a0']/g, '');
	if (cleaned === '' || !/^\d*[.,]?\d*([.,]\d+)*$/.test(cleaned) || !/\d/.test(cleaned)) {
		return null;
	}
	const lastComma = cleaned.lastIndexOf(',');
	const lastDot = cleaned.lastIndexOf('.');
	let normal: string;
	if (lastComma >= 0 && lastDot >= 0) {
		const decimal = lastComma > lastDot ? ',' : '.';
		const thousands = decimal === ',' ? '.' : ',';
		normal = cleaned.split(thousands).join('').replace(decimal, '.');
	} else if (/^\d{1,3}(,\d{3})+$/.test(cleaned) || (isMoney && /^\d{1,3}(\.\d{3})+$/.test(cleaned))) {
		normal = cleaned.replace(/[.,]/g, '');
	} else {
		normal = cleaned.replace(',', '.');
	}
	const value = Number(normal);
	return Number.isFinite(value) ? value : null;
}

/** Reads `12,50`, `€12.50`, `12.50 USD`. `currency` is null when the text doesn't say one. */
export function parseMoneyInput(text: string): { amount: number; currency: string | null } | null {
	const trimmed = text.trim();
	const symbol = /^[€$£¥]|[€$£¥]$/.exec(trimmed)?.[0];
	const code = /^[A-Za-z]{3}\b|\b[A-Za-z]{3}$/.exec(trimmed)?.[0];
	const rest = trimmed.replace(/[€$£¥]/g, '').replace(/[A-Za-z]{3}/, '');
	const amount = parseNumberInput(rest, true);
	if (amount == null) {
		return null;
	}
	return { amount, currency: symbol != null ? (SYMBOL_CURRENCIES[symbol] ?? null) : (code?.toUpperCase() ?? null) };
}

/** Parses `130 x 100 x 54`, `130×100`, `130, 100, 54` as millimetres */
export function parseSizeInput(text: string): { width: number; height: number; depth: number | null } | null {
	const numbers = text
		.split(/[x×*,/\s]+/i)
		.filter((part) => part !== '' && part !== 'mm')
		.map((part) => parseNumberInput(part));
	if (numbers.length < 2 || numbers.length > 3 || numbers.some((value) => value == null || value <= 0)) {
		return null;
	}
	const [width, height, depth] = numbers as number[];
	return width != null && height != null ? { width, height, depth: depth ?? null } : null;
}
