import { beforeEach, describe, expect, it, vi } from 'vitest';
import { carriedDismissals } from '@/modules/engine/diagram';
import data from './saved-list-data.json';
import { addSavedValue, forgetSavedValue, joinUnit, readSavedValues, splitUnit } from './savedValues';

describe('value and unit', () => {
	it.each(data.fixture.splits.map((entry) => [entry.text, entry.custom, entry.answer] as const))('splits %j', (text, custom, answer) => {
		expect(splitUnit(text, custom)).toEqual(answer);
	});
	it.each(data.fixture.joins.map((entry) => [entry.number, entry.unit, entry.answer] as const))('joins %j %j', (number, unit, answer) => {
		expect(joinUnit(number as string, unit as string)).toBe(answer);
	});
});

describe('old dismissals', () => {
	it.each(data.fixture.rekeyCases.map((entry, index) => [index, entry] as const))('case %i', (_index, entry) => {
		expect([...carriedDismissals(entry.dismissed, entry.issues, new Map(data.fixture.rekeyRules as [string, string][]))].sort()).toEqual(entry.answer);
	});
});

describe('saved lists', () => {
	beforeEach(() => {
		const stored = new Map<string, string>();
		vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) } });
	});
	it('keeps newest first, ignores repeats in any case, and forgets', () => {
		const key = `test-${Math.random()}`;
		addSavedValue(key, ' Acme ');
		addSavedValue(key, 'Bravo');
		addSavedValue(key, 'ACME');
		expect(readSavedValues(key)).toEqual(['Bravo', 'Acme']);
		expect(JSON.parse(window.localStorage.getItem(`${key}:anon`) ?? '[]')).toEqual(['Bravo', 'Acme']);
		forgetSavedValue(key, 'bravo');
		expect(readSavedValues(key)).toEqual(['Acme']);
	});
});
