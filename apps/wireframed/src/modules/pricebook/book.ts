import type { Currency } from '@/modules/settings/store';

/**
 * Your own prices, each held against a key. Saved books rely on these keys:
 *   component:<componentId>|<modelId>      a part, or component:<componentId> for every model
 *   fuse:<componentId>|<rating>            a fuse or breaker of that rating
 *   cable:<size>                           cable of that size, per metre or foot
 *   cable:supplied|<conductor>             a pre-terminated lead, each
 *   termination:<connector>|<stud>|<size>  a terminal; stud and size can be left out
 *   heatshrink:<size>                      heat shrink for that size; heatshrink: for any
 */
export interface PriceBookEntry {
	/** The item's key. */
	id: string;
	label: string;
	/** What it costs you. */
	cost?: number;
	/** What you charge. Estimates use this first. */
	price?: number;
	currency: Currency;
	unit: PriceUnit;
	supplier?: string;
	sku?: string;
}

export type PriceUnit = 'each' | 'm' | 'ft';

const KEY_KINDS = new Set(['component', 'fuse', 'cable', 'termination', 'heatshrink']);
const FEET_PER_METRE = 1 / 0.3048;

export const componentKey = (componentId: string, modelId?: string): string =>
	modelId ? `component:${componentId}|${modelId}` : `component:${componentId}`;

export function fuseKey(componentId: string, rating: string): string {
	const amps = /^\s*(\d+(?:\.\d+)?)\s*a?\s*$/i.exec(rating);
	return `fuse:${componentId}|${amps ? `${Number(amps[1])}A` : rating.trim()}`;
}

export const cableKey = (size: string): string => `cable:${size}`;
export const suppliedCableKey = (conductor: string): string => `cable:supplied|${conductor}`;
export const terminationKeys = (connector: string, size: string, stud = ''): string[] => [
	`termination:${connector}|${size}|${stud}`,
	`termination:${connector}|${size}`,
	`termination:${connector}||${size}`,
	`termination:${connector}||`
];
export const heatshrinkKeys = (size: string): string[] => [`heatshrink:${size}`, 'heatshrink:'];

const isKnownKeyKind = (key: string): boolean => KEY_KINDS.has(key.slice(0, key.indexOf(':')));

/**
 * The price to charge for one unit, per metre for cable: the entry's price, or its cost with any
 * markup on top. Null when the entry has neither figure.
 */
export function entryUnitPrice(entry: PriceBookEntry, markupPct: number | null = null): number | null {
	const amount = entry.price ?? (entry.cost === undefined || markupPct === null ? entry.cost : Math.round(entry.cost * (100 + markupPct)) / 100);
	if (amount === undefined) return null;
	return entry.unit === 'ft' ? amount * FEET_PER_METRE : amount;
}

/** The first of these keys the book holds, so a model's own entry beats its component's. */
export function priceEntryFor(book: PriceBookEntry[], keys: string[]): PriceBookEntry | null {
	for (const key of keys) {
		const entry = book.find((candidate) => candidate.id === key);
		if (entry) return entry;
	}
	return null;
}

// Reading a spreadsheet -------------------------------------------------------

const HEADER_KEY = 'Key';
const BYTE_ORDER_MARK = 0xfeff;
const CSV_COLUMNS = ['Key', 'Item', 'Unit', 'Cost', 'Price', 'Supplier', 'SKU'] as const;

export interface PriceBookImportProblem {
	/** The line in the file, counting from 1. Absent for a problem with the whole file. */
	line?: number;
	message: string;
}

export interface PriceBookImport {
	entries: PriceBookEntry[];
	problems: PriceBookImportProblem[];
}

function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	for (let index = 0; index < text.length; index++) {
		const letter = text[index] as string;
		if (quoted) {
			if (letter === '"' && text[index + 1] === '"') {
				cell += '"';
				index += 1;
			} else if (letter === '"') {
				quoted = false;
			} else {
				cell += letter;
			}
		} else if (letter === '"') {
			quoted = true;
		} else if (letter === ',') {
			row.push(cell);
			cell = '';
		} else if (letter === '\n') {
			row.push(cell.replace(/\r$/, ''));
			rows.push(row);
			row = [];
			cell = '';
		} else {
			cell += letter;
		}
	}
	if (cell !== '' || row.length > 0) {
		row.push(cell.replace(/\r$/, ''));
		rows.push(row);
	}
	return rows;
}

function parsePrice(raw: string): number | null {
	const cleaned = raw.trim().replace(/^[£$€]/, '').replaceAll(',', '');
	const value = Number(cleaned);
	return cleaned !== '' && Number.isFinite(value) && value >= 0 ? value : null;
}

const baseHeader = (header: string): string => header.replace(/\s*\(.*\)\s*$/, '').trim();

function headerCurrency(header: string): string | null {
	return /\(([A-Za-z]{3})\)/.exec(header)?.[1]?.toLowerCase() ?? null;
}

/**
 * Reads a price book file. Good lines come back with the bad ones listed, so a person can see
 * everything to fix at once. `isKnownKey` says whether a well-formed key names a real item.
 */
export function parsePriceBookCsv(
	text: string,
	options: { currency: Currency; isKnownKey?: (key: string) => boolean }
): PriceBookImport {
	const { currency, isKnownKey } = options;
	const fail = (message: string): PriceBookImport => ({ entries: [], problems: [{ message }] });
	const rows = parseCsv(text.codePointAt(0) === BYTE_ORDER_MARK ? text.slice(1) : text).filter((row) => row.some((cell) => cell.trim() !== ''));
	const [headerRow, ...lines] = rows;
	if (!headerRow) return fail('The file is empty.');
	if (headerRow.length === 1 && (headerRow[0] as string).includes(';')) {
		return fail('This file uses semicolons between columns. Save it as "CSV UTF-8 (comma delimited)" and upload it again.');
	}
	const columnOf = (name: string): number => headerRow.findIndex((header) => baseHeader(header).toLowerCase() === name.toLowerCase());
	const keyColumn = columnOf(HEADER_KEY);
	if (keyColumn < 0) {
		return fail(`No "${HEADER_KEY}" column. Start from a file downloaded from this page, and keep that column as it is.`);
	}
	const costColumn = columnOf('Cost');
	const priceColumn = columnOf('Price');
	const supplierColumn = columnOf('Supplier');
	const skuColumn = columnOf('SKU');
	const unitColumn = columnOf('Unit');
	const itemColumn = columnOf('Item');
	if ([costColumn, priceColumn, supplierColumn, skuColumn].every((column) => column < 0)) {
		return fail('No Cost, Price, Supplier or SKU column, so there is nothing in this file to import.');
	}
	for (const column of [costColumn, priceColumn]) {
		const named = column >= 0 ? headerCurrency(headerRow[column] as string) : null;
		if (named && named !== currency) {
			return fail(
				`The file's prices are in ${named.toUpperCase()}, but your price book is in ${currency.toUpperCase()}. Prices are never converted, so download a fresh file or change the price book currency first.`
			);
		}
	}

	const entries: PriceBookEntry[] = [];
	const problems: PriceBookImportProblem[] = [];
	const seen = new Map<string, number>();
	for (const [index, cells] of lines.entries()) {
		const line = index + 2;
		const cellAt = (column: number): string => (column >= 0 ? (cells[column] ?? '').trim() : '');
		const report = (message: string) => problems.push({ line, message });
		const key = cellAt(keyColumn);
		if (!key) {
			report('No key. Keep the key column exactly as downloaded.');
			continue;
		}
		if (!isKnownKeyKind(key)) {
			report(`"${key}" is not a key this page wrote.`);
			continue;
		}
		if (isKnownKey && !isKnownKey(key)) {
			report(`"${key}" is not an item in your price book. Keep the Key column exactly as downloaded, and save the file as "CSV UTF-8".`);
			continue;
		}
		const firstLine = seen.get(key);
		if (firstLine) {
			report(`Same key as line ${firstLine}. Each item can appear once.`);
			continue;
		}
		seen.set(key, line);

		const rawCost = cellAt(costColumn);
		const rawPrice = cellAt(priceColumn);
		const cost = rawCost ? parsePrice(rawCost) : undefined;
		const price = rawPrice ? parsePrice(rawPrice) : undefined;
		if (cost === null) {
			report(`Cost "${rawCost}" is not a price.`);
			continue;
		}
		if (price === null) {
			report(`Price "${rawPrice}" is not a price.`);
			continue;
		}
		const isCable = key.startsWith('cable:') && !key.startsWith('cable:supplied|');
		const rawUnit = cellAt(unitColumn).toLowerCase();
		if (isCable && rawUnit && rawUnit !== 'm' && rawUnit !== 'ft') {
			report(`Unit "${rawUnit}": cable is priced per m or per ft.`);
			continue;
		}
		const supplier = cellAt(supplierColumn);
		const sku = cellAt(skuColumn);
		// A downloaded file lists everything, and most lines stay blank.
		if (cost === undefined && price === undefined && !supplier && !sku) continue;
		entries.push({
			id: key,
			label: cellAt(itemColumn) || key,
			currency,
			unit: isCable ? ((rawUnit || 'm') as PriceUnit) : 'each',
			...(cost === undefined ? {} : { cost }),
			...(price === undefined ? {} : { price }),
			...(supplier ? { supplier } : {}),
			...(sku ? { sku } : {})
		});
	}
	return { entries, problems };
}

const csvCell = (value: string | number | undefined): string => {
	const text = String(value ?? '');
	return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The book as a file to edit and upload again. */
export function priceBookToCsv(entries: PriceBookEntry[], currency: Currency): string {
	const code = currency.toUpperCase();
	const header = CSV_COLUMNS.map((column) => (column === 'Cost' || column === 'Price' ? `${column} (${code})` : column));
	const rows = entries.map((entry) => [entry.id, entry.label, entry.unit, entry.cost, entry.price, entry.supplier, entry.sku]);
	return `${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}
