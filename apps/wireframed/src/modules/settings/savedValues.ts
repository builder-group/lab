import React from 'react';
import data from './saved-list-data.json';

// Things you've typed once and want again: property labels, unit symbols, chemistries, cable types
// and suppliers. Kept in this browser.

export const SAVED_LABELS = 'wf:customPropertyLabels';
export const SAVED_UNITS = 'wf:customUnitSymbols';
export const SAVED_CHEMISTRIES = 'wf:customChemistries';
export const SAVED_CABLE_TYPES = 'wf:customCableTypes';
export const SAVED_SUPPLIERS = 'wf:priceBookSuppliers';

const SHORT_LISTS = new Set([SAVED_UNITS, SAVED_CHEMISTRIES]);
const limitOf = (key: string): number => (SHORT_LISTS.has(key) ? 50 : 100);
const storageKey = (key: string): string => `${key}:anon`;

export const UNIT_GROUPS: { group: string; symbols: string[] }[] = data.unitGroups;
export const BUILT_IN_CHEMISTRIES: string[] = data.chemistries;
const BUILT_IN_UNITS = UNIT_GROUPS.flatMap((group) => group.symbols);

const memory = new Map<string, string[]>();
const listeners = new Set<() => void>();

export function readSavedValues(key: string): string[] {
	const known = memory.get(key);
	if (known) return known;
	let values: string[] = [];
	try {
		const parsed: unknown = JSON.parse(window.localStorage.getItem(storageKey(key)) ?? '[]');
		if (Array.isArray(parsed)) values = parsed.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').slice(0, limitOf(key));
	} catch {
		values = [];
	}
	memory.set(key, values);
	return values;
}

function write(key: string, values: string[]): void {
	memory.set(key, values);
	try {
		window.localStorage.setItem(storageKey(key), JSON.stringify(values.slice(0, limitOf(key))));
	} catch {
		// Used for this visit only if it can't be stored.
	}
	for (const listener of listeners) listener();
}

/** Newest first, and a value already there (whatever its case) isn't added twice. */
export function addSavedValue(key: string, text: string): void {
	const value = text.trim();
	const values = readSavedValues(key);
	if (!value || values.some((entry) => entry.toLowerCase() === value.toLowerCase())) return;
	write(key, [value, ...values].slice(0, limitOf(key)));
}

export function forgetSavedValue(key: string, text: string): void {
	write(key, readSavedValues(key).filter((entry) => entry.toLowerCase() !== text.toLowerCase()));
}

export function useSavedValues(key: string): { values: string[]; add: (text: string) => void; forget: (text: string) => void } {
	const values = React.useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		() => readSavedValues(key)
	);
	return React.useMemo(() => ({ values, add: (text: string) => addSavedValue(key, text), forget: (text: string) => forgetSavedValue(key, text) }), [key, values]);
}

/** A value's number and unit, when the end of it is a symbol we know. */
export function splitUnit(value: string, custom: readonly string[] = []): { magnitude: string; unit: string } {
	const text = value.trim();
	if (!text) return { magnitude: '', unit: '' };
	if (text.includes('/')) return { magnitude: text, unit: '' };
	const symbols = [...BUILT_IN_UNITS, ...custom].filter((symbol, index, all) => !!symbol && all.indexOf(symbol) === index).sort((a, b) => b.length - a.length);
	for (const symbol of symbols) {
		if (!text.endsWith(symbol)) continue;
		const before = text.slice(0, text.length - symbol.length);
		const last = before.length === 0 ? '' : (before[before.length - 1] as string);
		if (last && !/[\d)\s]/.test(last)) continue;
		const magnitude = before.trim();
		if (magnitude.length > 0 && /^[~\-+]?\d/.test(magnitude)) return { magnitude, unit: symbol };
	}
	return { magnitude: text, unit: '' };
}

export function joinUnit(magnitude: string, unit: string): string {
	const number = magnitude.trim();
	const symbol = unit.trim();
	return number ? (symbol ? `${number} ${symbol}` : number) : '';
}
