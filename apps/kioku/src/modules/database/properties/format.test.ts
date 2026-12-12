import { describe, expect, it } from 'vitest';
import {
	formatNumber,
	formatValue,
	isNumberRollup,
	readDate,
	readLinks,
	urlAddress,
	urlHost
} from './format';

describe('formatting', () => {
	it('should write a date property in its Date format', () => {
		const due = { name: 'Due', type: 'date' } as const;
		expect(formatValue('2026-10-12T09:30', due)).toBe('Oct 12, 2026 09:30');
		expect(formatValue('2026-10-02T09:30', { ...due, dateFormat: 'full' })).toBe(
			'October 2, 2026 09:30'
		);
		expect(
			formatValue({ start: '2026-07-01', end: '2026-09-30' }, { ...due, dateFormat: 'iso' })
		).toBe('2026-07-01 → 2026-09-30');
	});

	it('should read stored dates', () => {
		expect(readDate({ start: '2026-07-01', end: '2026-09-30' })).toEqual({
			start: '2026-07-01',
			end: '2026-09-30'
		});
		expect(readDate('2026-07-01/2026-09-30T18:00')).toEqual({
			start: '2026-07-01',
			end: '2026-09-30T18:00'
		});
		expect(readDate('2026-07-01')).toEqual({ start: '2026-07-01', end: null });
		expect(readDate('2026-07-01/soon')).toBeNull();
		expect(readDate('soon')).toBeNull();
	});

	it('should format numbers as percent and currency', () => {
		expect(formatNumber(0.756, { format: 'percent' })).toBe('75.6%');
		expect(formatNumber(1234.5, { format: 'currency', currency: 'USD' })).toBe('$1,234.50');
		expect(formatNumber(8123.4567)).toBe('8123.46');
		expect(formatNumber(3, { format: 'currency', currency: 'nope' })).toBe('nope 3');
	});

	it('should show values as text', () => {
		const date = { name: 'Due', type: 'date' } as const;
		expect(formatValue('2026-11-27', date)).toBe('Nov 27, 2026');
		// Text that looks like a date stays as typed
		expect(formatValue('2026-11-27', { name: 'Note', type: 'text' })).toBe('2026-11-27');
		expect(formatValue({ start: '2026-11-23', end: '2026-11-29' })).toBe('Nov 23 → Nov 29, 2026');
		expect(
			formatValue([
				{ path: 'Pillars/Health.md', title: 'Health' },
				{ path: null, title: 'Wealth' }
			])
		).toBe('Health, Wealth');
		expect(formatValue({ error: 'A depends on itself' })).toBe('Error: A depends on itself');
		expect(formatValue(true)).toBe('Yes');
	});

	it('should read related rows as the index sends them', () => {
		expect(readLinks([{ path: 'Pillars/Health.md', title: 'Health' }])).toEqual([
			{ path: 'Pillars/Health.md', title: 'Health' }
		]);
	});

	it('should show a link by its site', () => {
		expect(urlHost('https://www.github.com/builder-group/lab')).toBe('github.com');
		expect(urlHost('https://example.com/newsletter')).toBe('example.com');
		expect(urlHost('not a link')).toBe('not a link');
		expect(urlAddress('https://example.com/newsletter?week=2')).toBe(
			'example.com/newsletter?week=2'
		);
		expect(urlAddress('http://example.com/')).toBe('example.com');
		expect(urlAddress('not a link')).toBe('not a link');
		expect(urlHost('mailto:ada@example.com')).toBe('mailto:ada@example.com');
	});

	it('should give a rollup a number format only where its result is a number, as Notion does', () => {
		expect(isNumberRollup('sum', 'number')).toBe(true);
		expect(isNumberRollup('count', 'text')).toBe(true);
		expect(isNumberRollup('percent_checked', 'checkbox')).toBe(true);
		expect(isNumberRollup('show', 'number')).toBe(true);
		expect(isNumberRollup('show', 'text')).toBe(false);
		expect(isNumberRollup('max', 'date')).toBe(false);
		expect(isNumberRollup(null, 'number')).toBe(false);
	});
});
