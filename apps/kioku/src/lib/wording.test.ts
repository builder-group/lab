import { describe, expect, it } from 'vitest';
import {
	clock,
	count,
	counted,
	currency,
	dateText,
	decimal,
	fileSize,
	fullDay,
	fullTime,
	monthTitle,
	nearDay,
	percent,
	recentDay,
	recentTime,
	relativeTime,
	shortAge,
	shortDay,
	weekday
} from './wording';

// A Saturday
const TODAY = '2026-11-28';
const NOW = new Date(2026, 10, 28, 15, 0).getTime();
const at = (year: number, month: number, day: number, hours = 12, minutes = 0): number =>
	new Date(year, month - 1, day, hours, minutes).getTime();

describe('wording', () => {
	describe('days', () => {
		it('should write a moment and a stored day the same way, the month before the day', () => {
			expect(fullDay(at(2026, 12, 2))).toBe('Dec 2, 2026');
			expect(fullDay('2026-12-02T09:00')).toBe('Dec 2, 2026');
			expect(fullDay('2026-09-17')).toBe('Sep 17, 2026');
			expect(weekday('2026-11-29')).toBe('Sunday');
			expect(monthTitle('2026-12-02')).toBe('Dec 2026');
		});

		it('should name the year of a short day only in another year', () => {
			expect(shortDay(at(2026, 10, 17), NOW)).toBe('Oct 17');
			expect(shortDay(at(2025, 10, 17), NOW)).toBe('Oct 17, 2025');
		});

		it('should name today, tomorrow and yesterday', () => {
			expect(nearDay('2026-11-29T09:00', TODAY)).toBe('Tomorrow');
			expect(nearDay(at(2026, 11, 27), TODAY)).toBe('Yesterday');
			expect(nearDay('2026-11-30', TODAY)).toBeNull();
		});
	});

	describe('moments', () => {
		it('should write a moment in full with a 24-hour clock', () => {
			expect(clock(at(2026, 11, 30, 9, 5))).toBe('09:05');
			expect(fullTime(at(2026, 11, 30, 12, 54))).toBe('Nov 30, 2026 at 12:54');
		});

		it('should write History’s days and a version’s time', () => {
			expect(recentDay(at(2026, 11, 28, 9), NOW)).toBe('Today');
			expect(recentDay(at(2026, 11, 27, 23), NOW)).toBe('Yesterday');
			expect(recentDay(at(2025, 10, 17), NOW)).toBe('Oct 17, 2025');
			expect(recentTime(at(2026, 10, 17, 9, 24), NOW)).toBe('Oct 17 at 09:24');
		});

		it('should write how long ago, then the day', () => {
			expect(relativeTime(NOW - 30_000, NOW)).toBe('just now');
			expect(relativeTime(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
			expect(relativeTime(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago');
			expect(relativeTime(at(2026, 11, 12), NOW)).toBe('Nov 12');
			expect(shortAge(NOW - 5 * 60_000, NOW)).toBe('5m');
			expect(shortAge(NOW - 3 * 86_400_000, NOW)).toBe('3d');
			expect(shortAge(at(2025, 10, 17), NOW)).toBe('Oct 17, 2025');
		});
	});

	describe('dateText function', () => {
		it('should write a day or a range, the start’s year only when it differs', () => {
			expect(dateText({ start: '2026-10-12', end: null })).toBe('Oct 12, 2026');
			expect(dateText({ start: '2026-10-12T09:30', end: null })).toBe('Oct 12, 2026 09:30');
			expect(dateText({ start: '2026-07-01', end: '2026-09-30' })).toBe('Jul 1 → Sep 30, 2026');
			expect(dateText({ start: '2026-12-28', end: '2027-01-03' })).toBe(
				'Dec 28, 2026 → Jan 3, 2027'
			);
		});

		it('should write a day in a date property’s style', () => {
			const day = { start: '2026-10-02T09:30', end: null };
			expect(dateText(day, 'full')).toBe('October 2, 2026 09:30');
			expect(dateText(day, 'short')).toBe('10/02/2026 09:30');
			expect(dateText(day, 'iso')).toBe('2026-10-02 09:30');
			expect(dateText({ start: '2026-07-01', end: '2026-09-30' }, 'iso')).toBe(
				'2026-07-01 → 2026-09-30'
			);
		});

		it('should name near days in the relative style, as a date mention does', () => {
			expect(dateText({ start: TODAY, end: null }, 'relative', TODAY)).toBe('Today');
			expect(dateText({ start: '2026-11-29T09:00', end: null }, 'relative', TODAY)).toBe(
				'Tomorrow 09:00'
			);
			expect(dateText({ start: '2026-11-27', end: '2026-12-04' }, 'relative', TODAY)).toBe(
				'Yesterday → Dec 4, 2026'
			);
			// Across a year's end, and once the day has passed, the date again
			expect(dateText({ start: '2027-01-01', end: null }, 'relative', '2026-12-31')).toBe(
				'Tomorrow'
			);
			expect(dateText({ start: '2026-12-31', end: null }, 'relative', '2027-01-02')).toBe(
				'Dec 31, 2026'
			);
		});

		it('should keep text that isn’t a stored day as written', () => {
			expect(dateText({ start: 'soon', end: null })).toBe('soon');
		});
	});

	describe('numbers', () => {
		it('should group thousands and round to two decimals', () => {
			expect(count(12_345)).toBe('12,345');
			expect(counted(1, 'page', 'pages')).toBe('1 page');
			expect(counted(1_234, 'page', 'pages')).toBe('1,234 pages');
			expect(decimal(12_345.678)).toBe('12,345.68');
		});

		it('should write percents and currencies', () => {
			expect(percent(0.756)).toBe('76%');
			expect(percent(0.756, 1)).toBe('75.6%');
			expect(currency(1_234.5, 'USD')).toBe('$1,234.50');
			expect(currency(3, 'nope')).toBe('nope 3');
		});

		it('should write sizes as Finder does, in decimal units', () => {
			expect(fileSize(0)).toBe('0 bytes');
			expect(fileSize(1)).toBe('1 byte');
			expect(fileSize(18_400)).toBe('18 KB');
			expect(fileSize(4_200_000)).toBe('4.2 MB');
			expect(fileSize(999_700)).toBe('1 MB');
			expect(fileSize(1_300_000_000)).toBe('1.3 GB');
		});
	});
});
