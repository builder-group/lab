import type { DiagramDoc, MaterialOverride, MaterialPriceLock } from '@/modules/diagram/types';
import type { Line, MaterialMeta, MaterialRow, PriceEntry } from '@/modules/exports/materials';

// How a bill of materials line gets its prices: a price typed on
// this diagram beats a locked one, which beats the price book, which beats the estimate. A cost
// with no price of its own takes the line's markup rule first (`pricebook/rules.ts`).

const MINOR_PER_MAJOR = 100;
const FEET_PER_METRE = 1 / 0.3048;

function convertToLineUnit(minor: number, from: string | undefined, to: string): number {
	if (!from || from === to) return minor;
	if (from === 'ft' && to === 'm') return Math.round(minor * FEET_PER_METRE);
	if (from === 'm' && to === 'ft') return Math.round(minor / FEET_PER_METRE);
	return minor;
}

const toMinor = (major: number | undefined): number | null => (major === undefined ? null : Math.round(major * MINOR_PER_MAJOR));

interface PriceInputs {
	bookCostMinor: number | null;
	bookSellMinor: number | null;
	estimateSellMinor: number | null;
	markupPct: number | null;
	markupFrom: string | null;
}

const withMarkup = (costMinor: number, pct: number): number => Math.round(costMinor * (1 + pct / 100));

function sellFrom(inputs: PriceInputs): { cost: number | null; sell: number | null } {
	if (inputs.bookSellMinor !== null) return { cost: inputs.bookCostMinor, sell: inputs.bookSellMinor };
	if (inputs.bookCostMinor !== null && inputs.markupPct !== null) return { cost: inputs.bookCostMinor, sell: withMarkup(inputs.bookCostMinor, inputs.markupPct) };
	return { cost: inputs.bookCostMinor, sell: inputs.estimateSellMinor };
}

type PricedColumns = Omit<MaterialRow, 'key' | 'category' | 'categoryLabel' | 'brand' | 'spec' | 'unit'>;

/** Works out a line's figures from what the drawing needs, the price book and what's typed on the diagram. */
export function priceLine(line: Line, book: PriceEntry | null, override: MaterialOverride | null, currency: string, markup: { pct: number; from: string } | null = null): PricedColumns {
	let staleCurrency: string | null = null;
	let bookCostMinor: number | null = null;
	let bookSellMinor: number | null = null;
	if (book) {
		if (!book.currency || book.currency === currency) {
			const cost = toMinor(book.cost);
			const sell = toMinor(book.price);
			bookCostMinor = cost === null ? null : convertToLineUnit(cost, book.unit, line.unit);
			bookSellMinor = sell === null ? null : convertToLineUnit(sell, book.unit, line.unit);
		} else if (book.cost !== undefined || book.price !== undefined) {
			staleCurrency = book.currency;
		}
	}

	let typedCost: number | null = null;
	let typedSell: number | null = null;
	if (override && (override.costMinor !== undefined || override.sellMinor !== undefined)) {
		if (!override.currency || override.currency === currency) {
			typedCost = override.costMinor ?? null;
			typedSell = override.sellMinor ?? null;
		} else {
			staleCurrency = override.currency;
		}
	}

	let lock: MaterialPriceLock | null = override?.locked ?? null;
	if (lock && lock.currency !== currency) {
		staleCurrency ??= lock.currency;
		lock = null;
	}
	const unlocked = (minor: number | undefined): number | null => (minor === undefined || !lock ? null : convertToLineUnit(minor, lock.unit, line.unit));
	const live: PriceInputs = { bookCostMinor, bookSellMinor, estimateSellMinor: line.estimate, markupPct: markup?.pct ?? null, markupFrom: markup?.from ?? null };
	const inForce: PriceInputs = lock
		? { bookCostMinor: unlocked(lock.bookCostMinor), bookSellMinor: unlocked(lock.bookSellMinor), estimateSellMinor: unlocked(lock.estimateSellMinor), markupPct: lock.markupPct ?? null, markupFrom: lock.markupFrom ?? null }
		: live;

	const derivedNow = sellFrom(live);
	const lockedPrices = lock ? sellFrom(inForce) : null;
	const lockChanged = !!lockedPrices && (lockedPrices.cost !== derivedNow.cost || lockedPrices.sell !== derivedNow.sell);

	const unitCostMinor = typedCost ?? inForce.bookCostMinor;
	const costSource: MaterialMeta['costSource'] = typedCost !== null ? 'typed' : inForce.bookCostMinor !== null ? 'book' : null;
	const markedUp = unitCostMinor !== null && inForce.markupPct !== null ? withMarkup(unitCostMinor, inForce.markupPct) : null;
	const unitSellMinor = typedSell ?? inForce.bookSellMinor ?? markedUp ?? inForce.estimateSellMinor;
	const sellSource: MaterialMeta['sellSource'] = typedSell !== null ? 'typed' : inForce.bookSellMinor !== null ? 'book' : markedUp !== null ? 'markup' : inForce.estimateSellMinor !== null ? 'estimate' : null;

	const quantity = typeof override?.quantity === 'number' && Number.isFinite(override.quantity) && override.quantity >= 0 ? override.quantity : line.quantity;
	const derivedSupplier = book?.supplier ?? '';
	const derivedSku = book?.sku ?? line.sku;
	return {
		description: override?.description ?? line.description,
		quantity,
		supplier: override?.supplier ?? derivedSupplier,
		sku: override?.sku ?? derivedSku,
		notes: override?.notes ?? '',
		unitCostMinor,
		unitSellMinor,
		lineCostMinor: unitCostMinor === null ? null : Math.round(unitCostMinor * quantity),
		lineSellMinor: unitSellMinor === null ? null : Math.round(unitSellMinor * quantity),
		marginPct: unitCostMinor !== null && unitSellMinor !== null && unitSellMinor > 0 ? ((unitSellMinor - unitCostMinor) / unitSellMinor) * 100 : null,
		source: sellSource === 'typed' ? 'Typed on this diagram' : sellSource === 'book' ? 'Price book' : sellSource === 'markup' ? 'Price book cost + markup' : sellSource === 'estimate' ? 'Wireframed estimate' : '',
		sourceKey: sellSource,
		excluded: override?.excluded === true,
		meta: {
			derived: { description: line.description, quantity: line.quantity, supplier: derivedSupplier, sku: derivedSku, unitCostMinor: derivedNow.cost, unitSellMinor: derivedNow.sell },
			live,
			overridden: {
				description: override?.description !== undefined,
				quantity: typeof override?.quantity === 'number',
				supplier: override?.supplier !== undefined,
				sku: override?.sku !== undefined,
				cost: typedCost !== null,
				sell: typedSell !== null,
				notes: override?.notes !== undefined
			},
			costSource,
			sellSource,
			markupPct: inForce.markupPct,
			markupFrom: inForce.markupFrom,
			lock,
			lockChanged,
			staleCurrency,
			priceKey: line.priceKeys[0] ?? line.key,
			bookEntry: book,
			sourceNodeIds: line.sourceNodeIds,
			sourceWireIds: line.sourceWireIds,
			kind: line.kind,
			drawingNodeIds: line.drawingNodeIds ?? [],
			instanceLabels: line.instanceLabels ?? [],
			lengthUnknown: line.lengthUnknown ?? false
		}
	};
}

/** Typing a part's name here renames it on the drawing, as long as the line still reads the part's own label. */
export const renamesOnDrawing = (row: MaterialRow): boolean => row.meta.kind === 'component' && row.meta.drawingNodeIds.length > 0 && !row.meta.overridden.description && row.meta.instanceLabels.includes(row.meta.derived.description);

export type OverridePatch = { [Key in keyof MaterialOverride]?: MaterialOverride[Key] | null };

/** Null, an empty string and false all mean "follow the drawing again". */
function mergeOverride(current: MaterialOverride | undefined, patch: OverridePatch): MaterialOverride | null {
	const next: Record<string, unknown> = { ...(current ?? {}) };
	for (const [key, value] of Object.entries(patch)) {
		if (value === null || value === undefined || value === '' || value === false) delete next[key];
		else next[key] = value;
	}
	if (next['costMinor'] === undefined && next['sellMinor'] === undefined) delete next['currency'];
	return Object.keys(next).length === 0 ? null : (next as MaterialOverride);
}

/** One line's override, and any left over from lines no longer on the drawing are dropped. */
export function setMaterialOverride(doc: DiagramDoc, key: string, patch: OverridePatch, liveKeys?: Set<string>): DiagramDoc {
	const merged = mergeOverride(doc.materialsOverrides?.[key], patch);
	const kept = Object.entries(doc.materialsOverrides ?? {}).filter(([candidate]) => candidate !== key && (!liveKeys || liveKeys.has(candidate)));
	const all = Object.fromEntries(merged ? [...kept, [key, merged]] : kept);
	const { materialsOverrides: _previous, ...rest } = doc;
	return Object.keys(all).length > 0 ? { ...rest, materialsOverrides: all } : rest;
}

function lockOf(row: MaterialRow, at: string, currency: string): MaterialPriceLock {
	const { live } = row.meta;
	return {
		at,
		currency,
		unit: row.unit,
		...(live.bookCostMinor !== null ? { bookCostMinor: live.bookCostMinor } : {}),
		...(live.bookSellMinor !== null ? { bookSellMinor: live.bookSellMinor } : {}),
		...(live.estimateSellMinor !== null ? { estimateSellMinor: live.estimateSellMinor } : {}),
		...(live.markupPct !== null ? { markupPct: live.markupPct } : {}),
		...(live.markupFrom !== null ? { markupFrom: live.markupFrom } : {})
	};
}

/** Locking holds today's figures. Typed prices stay typed, and locking again takes the price book as it is now. */
export function lockLines(doc: DiagramDoc, rows: MaterialRow[], currency: string, at: string): DiagramDoc {
	return rows.reduce((current, row) => setMaterialOverride(current, row.key, { locked: lockOf(row, at, currency) }), doc);
}

export function unlockLines(doc: DiagramDoc, rows: MaterialRow[]): DiagramDoc {
	return rows.reduce((current, row) => setMaterialOverride(current, row.key, { locked: null }), doc);
}

/** The latest lock on the bill, and what has moved since. */
export function lockSummary(rows: MaterialRow[]): { at: string; changed: MaterialRow[]; added: MaterialRow[] } | null {
	let at: string | null = null;
	for (const row of rows) if (row.meta.lock && (!at || row.meta.lock.at > at)) at = row.meta.lock.at;
	if (!at) return null;
	return {
		at,
		changed: rows.filter((row) => row.meta.lockChanged && !row.excluded),
		added: rows.filter((row) => !row.meta.lock && !row.excluded)
	};
}

/** Whether a line says something the price book doesn't yet. */
export function hasUnsavedPrice(row: MaterialRow): boolean {
	if (row.excluded) return false;
	const entry = row.meta.bookEntry;
	const bookCost = entry?.cost !== undefined ? Math.round(entry.cost * MINOR_PER_MAJOR) : null;
	const bookSell = entry?.price !== undefined ? Math.round(entry.price * MINOR_PER_MAJOR) : null;
	return (
		(row.meta.costSource === 'typed' && row.unitCostMinor !== bookCost) ||
		(row.meta.sellSource === 'typed' && row.unitSellMinor !== bookSell) ||
		(row.supplier !== '' && row.supplier !== (entry?.supplier ?? '')) ||
		(row.sku !== '' && row.sku !== (entry?.sku ?? ''))
	);
}

/** Undoes what saving to the price book made unnecessary. */
export const AFTER_SAVING_TO_BOOK: OverridePatch = { costMinor: null, sellMinor: null, currency: null, supplier: null, sku: null };

/** Reads a typed price into minor units. Takes "1,234.50", "1.234,50" and "£12". */
export function parsePriceInput(text: string): number | null {
	if (/\d[^\d\s.,'’]+\d/.test(text)) return null;
	const cleaned = text.replace(/[^\d.,-]/g, '');
	if (cleaned === '' || cleaned.includes('-')) return null;
	let plain = cleaned;
	const dot = cleaned.lastIndexOf('.');
	const comma = cleaned.lastIndexOf(',');
	if (dot !== -1 && comma !== -1) {
		plain = dot > comma ? cleaned.replace(/,/g, '') : cleaned.replace(/\./g, '').replace(',', '.');
	} else if (comma !== -1) {
		const commas = cleaned.split(',').length - 1;
		const after = cleaned.slice(comma + 1);
		plain = commas === 1 && after.length === 3 ? cleaned.replace(',', '') : commas > 1 ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.');
	} else if ((cleaned.match(/\./g) ?? []).length > 1) {
		plain = cleaned.replace(/\./g, '');
	}
	const value = Number(plain);
	return Number.isFinite(value) && value >= 0 ? Math.round(value * MINOR_PER_MAJOR) : null;
}
