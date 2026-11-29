import { describe, expect, it } from 'vitest';
import { describeRepeat } from './repeat';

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
