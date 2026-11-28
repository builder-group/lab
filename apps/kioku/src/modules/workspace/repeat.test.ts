import { describe, expect, it } from 'vitest';
import { describeRepeat, dueOccurrence, occurrence } from './repeat';

// Saturday 28 November 2026, 10:30
const NOW = new Date(2026, 10, 28, 10, 30);

describe('dueOccurrence function', () => {
	it('should make today’s page, once its time has come', () => {
		expect(dueOccurrence({ template: 'Daily', every: 'day' }, NOW)).toEqual({
			date: new Date(2026, 10, 28),
			title: '2026-11-28',
			value: '2026-11-28'
		});
		expect(dueOccurrence({ template: 'Daily', every: 'day', at: '11:00' }, NOW)).toBeNull();
	});

	it('should make this week’s page from its last chosen day, with the week as a range', () => {
		const due = dueOccurrence(
			{ template: 'Weekly', every: 'week', weekdays: ['monday', 'thursday'] },
			NOW
		);
		expect(due?.date).toEqual(new Date(2026, 10, 26));
		expect(due?.title).toBe('2026-W48');
		expect(due?.value).toEqual({ start: '2026-11-23', end: '2026-11-29' });
		// A day still to come this week isn't due, and last week's is never made up for
		expect(
			dueOccurrence({ template: 'Weekly', every: 'week', weekdays: ['sunday'] }, NOW)
		).toBeNull();
	});

	it('should make the month’s, quarter’s and year’s pages from their day', () => {
		const month = dueOccurrence(
			{ template: 'Monthly', every: 'month', day: 31 },
			new Date(2026, 1, 28)
		);
		expect(month?.date).toEqual(new Date(2026, 1, 28));
		expect(month?.value).toEqual({ start: '2026-02-01', end: '2026-02-28' });
		expect(dueOccurrence({ template: 'M', every: 'month', day: 30 }, NOW)).toBeNull();
		expect(dueOccurrence({ template: 'Q', every: 'quarter' }, NOW)?.title).toBe('2026-Q4');
		const year = dueOccurrence({ template: 'Y', every: 'year', title: 'Review {{year}}' }, NOW);
		expect(year?.title).toBe('Review 2026');
	});
});

describe('occurrence function', () => {
	it('should give a day’s page even before its time', () => {
		expect(occurrence({ template: 'Daily', every: 'day', at: '23:00' }, NOW).title).toBe(
			'2026-11-28'
		);
	});
});

describe('describeRepeat function', () => {
	it('should say how a template repeats', () => {
		expect(describeRepeat({ template: 'D', every: 'day', at: '08:00' })).toBe('Every day at 08:00');
		expect(describeRepeat({ template: 'W', every: 'week', weekdays: ['monday', 'friday'] })).toBe(
			'Every week on Monday and Friday'
		);
		expect(describeRepeat({ template: 'M', every: 'month', day: 2 })).toBe(
			'Every month on the 2nd'
		);
	});
});
