import { describe, expect, it } from 'vitest';
import { dailyPath, isoWeek, renderTemplate, weeklyReviewPath } from './templates';

describe('templates', () => {
	it('names journal pages by day and reviews by ISO week', () => {
		const date = new Date(2026, 10, 27);
		expect(dailyPath(date)).toBe('Journal/2026-11-27.md');
		expect(weeklyReviewPath(date)).toBe('Reviews/2026-W48.md');
	});

	it('puts days around new year into the right ISO week', () => {
		expect(isoWeek(new Date(2027, 0, 1))).toBe('2026-W53');
		expect(isoWeek(new Date(2025, 11, 29))).toBe('2026-W01');
	});

	it('fills known variables and leaves unknown ones', () => {
		const text = renderTemplate('# {{weekday}} {{date:iso}} {{nope}}', new Date(2026, 10, 27), 'x');
		expect(text).toBe('# Friday 2026-11-27 {{nope}}');
	});
});
