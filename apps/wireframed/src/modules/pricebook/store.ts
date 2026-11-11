import React from 'react';
import { localStore, PRICE_BOOK_STORE } from '@/modules/diagram/storage';
import type { Money } from '@/modules/catalog';
import { getDiagramDefaults, type Currency } from '@/modules/settings/store';
import { entryUnitPrice, type PriceBookEntry } from './book';
import { markupFor, pricingRules } from './rules';

const store = localStore<PriceBookEntry>(PRICE_BOOK_STORE);

// Estimates are worked out synchronously, so the book is held in memory once read.
let entries = new Map<string, PriceBookEntry>();
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function publish(next: Map<string, PriceBookEntry>): void {
	entries = next;
	for (const listener of listeners) listener();
}

/** Puts a book in memory without touching storage. */
export function setLoadedPriceBook(records: PriceBookEntry[]): void {
	publish(new Map(records.map((record) => [record.id, record])));
}

export function loadPriceBook(): Promise<void> {
	loading ??= store.all().then(setLoadedPriceBook);
	return loading;
}

const CURRENCY_KEY = 'wireframe-price-book-currency';

/** The currency the book's prices are in. Prices are never converted, so it's separate from the display currency. */
export function priceBookCurrency(): Currency {
	try {
		const stored = window.localStorage.getItem(CURRENCY_KEY);
		if (stored === 'gbp' || stored === 'usd' || stored === 'eur') return stored;
	} catch {
		// Falls through to the display currency.
	}
	return getDiagramDefaults().currency;
}

export function setPriceBookCurrency(currency: Currency): void {
	try {
		window.localStorage.setItem(CURRENCY_KEY, currency);
	} catch {
		// Used for this visit only if it can't be stored.
	}
}

export const priceBookEntries = (): PriceBookEntry[] => [...entries.values()].sort((a, b) => a.id.localeCompare(b.id));

export async function savePriceBookEntries(records: PriceBookEntry[]): Promise<void> {
	await store.putAll(records);
	const next = new Map(entries);
	for (const record of records) next.set(record.id, record);
	publish(next);
}

export async function removePriceBookEntry(id: string): Promise<void> {
	await store.remove(id);
	const next = new Map(entries);
	next.delete(id);
	publish(next);
}

/**
 * The cost to use for an item, from the first of these keys in the book. A cost with no price takes
 * the line's markup, as it does on the bill of materials. Only the book's own currency changes,
 * because prices are never converted.
 */
export function priceBookOverride(keys: string[], listPrice: Money | null, line: { category: string; brandKey?: string }): Money | null {
	for (const key of keys) {
		const entry = entries.get(key);
		const amount = entry && entryUnitPrice(entry, markupFor(line.category, line.brandKey ?? '', pricingRules())?.pct ?? null);
		if (entry && amount !== null && amount !== undefined) {
			return { ...(listPrice ?? { gbp: 0, usd: 0, eur: 0 }), [entry.currency]: amount };
		}
	}
	return listPrice;
}

export function usePriceBook(): PriceBookEntry[] {
	const [book, setBook] = React.useState(priceBookEntries);
	React.useEffect(() => {
		const refresh = () => setBook(priceBookEntries());
		listeners.add(refresh);
		loadPriceBook().then(refresh).catch(() => undefined);
		return () => {
			listeners.delete(refresh);
		};
	}, []);
	return book;
}
