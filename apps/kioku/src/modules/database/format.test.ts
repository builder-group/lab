import { describe, expect, it } from 'vitest';
import {
	formatDate,
	formatDay,
	formatNumber,
	formatValue,
	linksInFolder,
	linkTitle,
	readDate,
	readLinks,
	urlHost,
	writeDate
} from './format';

describe('formatting', () => {
	it('should write dates and ranges in words', () => {
		expect(formatDate({ start: '2026-10-12', end: null })).toBe('12 Oct 2026');
		expect(formatDate({ start: '2026-07-01', end: '2026-09-30' })).toBe('1 Jul → 30 Sep 2026');
		expect(formatDate({ start: '2026-12-28', end: '2027-01-03' })).toBe('28 Dec 2026 → 3 Jan 2027');
		expect(formatDate({ start: '2026-10-12T09:30', end: null })).toBe('12 Oct 2026 09:30');
	});

	it('should write a day in the property’s date format', () => {
		const day = '2026-10-02T09:30';
		expect(formatDay(day, true, 'full')).toBe('2 October 2026 09:30');
		expect(formatDay(day, true, 'short')).toBe('02/10/2026 09:30');
		expect(formatDay(day, true, 'iso')).toBe('2026-10-02 09:30');
		expect(formatDay('2026-10-02', true, 'relative', '2026-10-01')).toBe('Tomorrow');
		expect(formatDay('2026-10-02', true, 'relative', '2026-10-02')).toBe('Today');
		expect(formatDay('2026-10-02', true, 'relative', '2026-11-02')).toBe('2 Oct 2026');
		expect(formatDate({ start: '2026-07-01', end: '2026-09-30' }, 'iso')).toBe(
			'2026-07-01 → 2026-09-30'
		);
	});

	it('should read and write stored dates', () => {
		expect(readDate({ start: '2026-07-01', end: '2026-09-30' })).toEqual({
			start: '2026-07-01',
			end: '2026-09-30'
		});
		expect(readDate('soon')).toBeNull();
		expect(writeDate({ start: '2026-07-01', end: '2026-07-01' })).toBe('2026-07-01');
		expect(writeDate({ start: '2026-07-01', end: '2026-07-03' })).toEqual({
			start: '2026-07-01',
			end: '2026-07-03'
		});
	});

	it('should format numbers as percent and currency', () => {
		expect(formatNumber(0.756, { format: 'percent' })).toBe('75.6%');
		expect(formatNumber(1234.5, { format: 'currency', currency: 'USD' })).toBe('$1,234.50');
		expect(formatNumber(8123.4567)).toBe('8123.46');
		expect(formatNumber(3, { format: 'currency', currency: 'nope' })).toBe('nope 3');
	});

	it('should show values as text', () => {
		const date = { name: 'Due', type: 'date' } as const;
		expect(formatValue('2026-11-27', date)).toBe('27 Nov 2026');
		// Text that looks like a date stays as typed
		expect(formatValue('2026-11-27', { name: 'Note', type: 'text' })).toBe('2026-11-27');
		expect(formatValue({ start: '2026-11-23', end: '2026-11-29' })).toBe('23 Nov → 29 Nov 2026');
		expect(
			formatValue([
				{ path: 'Pillars/Health.md', title: 'Health' },
				{ path: null, title: 'Wealth' }
			])
		).toBe('Health, Wealth');
		expect(formatValue({ error: 'A depends on itself' })).toBe('Error: A depends on itself');
		expect(formatValue(true)).toBe('Yes');
	});

	it('should read links from the index and from frontmatter', () => {
		expect(readLinks([{ path: 'Pillars/Health.md', title: 'Health' }])).toEqual([
			{ path: 'Pillars/Health.md', title: 'Health' }
		]);
		expect(readLinks('[[Health]]')).toEqual([{ path: null, title: 'Health' }]);
		expect(linkTitle('[[Pillars/Health#Goals|the body]]')).toBe('Health');
	});

	it('should find frontmatter links among the related database’s pages before the index has them', () => {
		const exists = (path: string): boolean => path === 'Daily/2026-11-30.md';
		expect(linksInFolder(['[[2026-11-30]]', '[[2026-12-01]]'], 'Daily', exists)).toEqual([
			{ path: 'Daily/2026-11-30.md', title: '2026-11-30' },
			{ path: null, title: '2026-12-01' }
		]);
	});

	it('should show a link by its site', () => {
		expect(urlHost('https://www.github.com/builder-group/lab')).toBe('github.com');
		expect(urlHost('https://example.com/newsletter')).toBe('example.com');
		expect(urlHost('not a link')).toBe('not a link');
		expect(urlHost('mailto:ada@example.com')).toBe('mailto:ada@example.com');
	});
});
