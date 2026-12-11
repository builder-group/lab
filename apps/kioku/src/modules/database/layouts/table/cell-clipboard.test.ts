import { describe, expect, it } from 'vitest';
import type { TProperty } from '../../database';
import { cellText, fromTsv, pastedValue, toTsv } from './cell-clipboard';

const STATUS: TProperty = { name: 'Status', type: 'status', options: ['Not started', 'Done'] };
const TAGS: TProperty = { name: 'Tags', type: 'multi_select', options: ['Writing', 'Money'] };
const DUE: TProperty = { name: 'Due', type: 'date' };
const SHARE: TProperty = { name: 'Share', type: 'number', format: 'percent' };

describe('cell clipboard', () => {
	it('should read pasted rows and cells as spreadsheets write them', () => {
		expect(fromTsv('a\tb\r\nc\td\r\n')).toEqual([
			['a', 'b'],
			['c', 'd']
		]);
		// A cell holding line breaks is quoted; quotes in the middle of one are its text
		expect(fromTsv('"two\nlines ""here"""\tb\n6" pipe\t"so"')).toEqual([
			['two\nlines "here"', 'b'],
			['6" pipe', '"so"']
		]);
		expect(toTsv([['one\ttwo', 'x']])).toBe('one two\tx');
	});

	it('should give pasted text the target cell’s type', () => {
		expect(pastedValue('done', STATUS)).toBe('Done');
		expect(pastedValue('writing, New', TAGS)).toEqual(['Writing', 'New']);
		// The day pasted, which Rust writes as the format stores a day
		expect(pastedValue('2026-12-02', DUE)).toEqual({ start: '2026-12-02', end: null });
		expect(pastedValue('December 2, 2026', DUE)).toEqual({ start: '2026-12-02', end: null });
		expect(pastedValue('50%', SHARE)).toBe(0.5);
		expect(pastedValue('Yes', { name: 'Done', type: 'checkbox' })).toBe(true);
		expect(pastedValue('', STATUS)).toBeNull();
	});

	it('should copy a value as text that pastes back as the same value', () => {
		for (const [value, property] of [
			['Done', STATUS],
			[['Writing', 'Money'], TAGS],
			[{ start: '2026-12-02', end: '2026-12-04' }, DUE],
			[0.25, SHARE]
		] as const) {
			expect(pastedValue(cellText(value, property), property)).toEqual(value);
		}
	});
});
