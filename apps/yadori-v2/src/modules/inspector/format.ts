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
		return unitText !== '' ? `${tidyText(value)} ${unitText}` : tidyText(value);
	}
	if (Array.isArray(value)) {
		return value.map((item) => formatFactValue(item)).join(', ');
	}
	return Object.entries(value)
		.map(([key, item]) => `${humanise(key)} ${formatFactValue(item)}`)
		.join(', ');
}

export function formatWorkingValue(value: TCore.WorkingValue | null | undefined): string {
	return value != null ? formatFactValue(value.value, value.unit) : 'unknown';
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
