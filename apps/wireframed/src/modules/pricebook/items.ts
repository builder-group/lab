import type { PaletteEntry } from '@/modules/catalog';
import { tables } from '@/modules/electrical/tables';
import { cableKey, componentKey, heatshrinkKeys, type PriceBookEntry, type PriceUnit } from './book';

export interface PriceBookItem {
	id: string;
	label: string;
	unit: PriceUnit;
}

/** Everything a price can be held against, for the picker and the downloadable file. */
export function priceBookItems(palette: PaletteEntry[], formatSize: (size: number, unit: string) => string): PriceBookItem[] {
	const parts = palette
		.filter((entry) => !entry.categories.includes('general'))
		.map((entry): PriceBookItem => ({ id: componentKey(entry.baseComponentId ?? entry.id), label: entry.label, unit: 'each' }));
	const cables = [
		...tables.mm2Sizes.map((size) => formatSize(size, 'mm2')),
		...tables.awgSizes.map(({ area }) => formatSize(area, 'AWG'))
	].map((size): PriceBookItem => ({ id: cableKey(size), label: `${size} cable`, unit: 'm' }));
	const shrink: PriceBookItem = { id: heatshrinkKeys('')[1] as string, label: 'Heat shrink, any size', unit: 'each' };
	return [...parts, ...cables, shrink];
}

/** A blank line per item, with the prices already in the book filled in. */
export function templateEntries(items: PriceBookItem[], book: PriceBookEntry[], currency: PriceBookEntry['currency']): PriceBookEntry[] {
	const blanks = items.filter((item) => !book.some((entry) => entry.id === item.id)).map((item) => ({ ...item, currency }));
	return [...book, ...blanks];
}

/** Whether a key in an uploaded file names something real. Models and terminals aren't listed, so only their component is checked. */
export function isKnownPriceKey(key: string, partIds: Set<string>): boolean {
	const kind = key.slice(0, key.indexOf(':'));
	if (kind !== 'component' && kind !== 'fuse') return true;
	const rest = key.slice(key.indexOf(':') + 1);
	return partIds.has(rest.split('|')[0] as string);
}
