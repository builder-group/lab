import { describe, expect, it } from 'vitest';
import { addMonths, dateLabel, parseDateText, parseTimeText } from './dates';

// A Saturday
const TODAY = '2026-11-28';

describe('dates', () => {
	describe('parseDateText function', () => {
		it('should read relative days', () => {
			expect(parseDateText('today', TODAY)).toBe('2026-11-28');
			expect(parseDateText('Tomorrow', TODAY)).toBe('2026-11-29');
			expect(parseDateText(' yesterday ', TODAY)).toBe('2026-11-27');
			expect(parseDateText('in 3 days', TODAY)).toBe('2026-12-01');
			expect(parseDateText('in 2 weeks', TODAY)).toBe('2026-12-12');
			expect(parseDateText('2 days ago', TODAY)).toBe('2026-11-26');
			expect(parseDateText('in 3 months', TODAY)).toBe('2027-02-28');
		});

		it('should read weekdays as the next one, or in next, last or this week', () => {
			expect(parseDateText('fri', TODAY)).toBe('2026-12-04');
			expect(parseDateText('next fri', TODAY)).toBe('2026-12-04');
			expect(parseDateText('next friday', '2026-11-30')).toBe('2026-12-11');
			expect(parseDateText('fri', '2026-11-30')).toBe('2026-12-04');
			expect(parseDateText('last mon', TODAY)).toBe('2026-11-16');
			expect(parseDateText('this monday', TODAY)).toBe('2026-11-23');
			expect(parseDateText('sat', TODAY)).toBe('2026-12-05');
		});

		it('should read named months, either way round, with an optional year', () => {
			expect(parseDateText('dec 2', TODAY)).toBe('2026-12-02');
			expect(parseDateText('December 2nd, 2027', TODAY)).toBe('2027-12-02');
			expect(parseDateText('2 Dec', TODAY)).toBe('2026-12-02');
			expect(parseDateText('2 september 2025', TODAY)).toBe('2025-09-02');
		});

		it('should read ISO and day-first numeric dates', () => {
			expect(parseDateText('2026-12-02', TODAY)).toBe('2026-12-02');
			expect(parseDateText('2026-1-5', TODAY)).toBe('2026-01-05');
			expect(parseDateText('2.12.2026', TODAY)).toBe('2026-12-02');
			expect(parseDateText('02/12/2026', TODAY)).toBe('2026-12-02');
		});

		it('should return null for text that is no day', () => {
			expect(parseDateText('', TODAY)).toBeNull();
			expect(parseDateText('soon', TODAY)).toBeNull();
			expect(parseDateText('feb 30', TODAY)).toBeNull();
			expect(parseDateText('2026-13-01', TODAY)).toBeNull();
			expect(parseDateText('dec', TODAY)).toBeNull();
			expect(parseDateText('f', TODAY)).toBeNull();
		});
	});

	describe('parseTimeText function', () => {
		it('should read 24-hour and am/pm times', () => {
			expect(parseTimeText('9')).toBe('09:00');
			expect(parseTimeText('9:30')).toBe('09:30');
			expect(parseTimeText('930')).toBe('09:30');
			expect(parseTimeText('14:05')).toBe('14:05');
			expect(parseTimeText('2pm')).toBe('14:00');
			expect(parseTimeText('12 am')).toBe('00:00');
			expect(parseTimeText('25:00')).toBeNull();
			expect(parseTimeText('13pm')).toBeNull();
			expect(parseTimeText('noon')).toBeNull();
		});
	});

	describe('dateLabel function', () => {
		it('should name near days and write others out, with times and ranges', () => {
			expect(dateLabel({ start: TODAY, end: null }, TODAY)).toBe('Today');
			expect(dateLabel({ start: '2026-11-29T09:00', end: null }, TODAY)).toBe('Tomorrow 09:00');
			expect(dateLabel({ start: '2026-12-02', end: null }, TODAY)).toBe('2 Dec 2026');
			expect(dateLabel({ start: '2026-11-27', end: '2026-12-04' }, TODAY)).toBe(
				'Yesterday → 4 Dec 2026'
			);
		});
	});

	it('should keep the last day of a shorter month when adding months', () => {
		expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
		expect(addMonths('2026-03-15', -3)).toBe('2025-12-15');
	});
});
