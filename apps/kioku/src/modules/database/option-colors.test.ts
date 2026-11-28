import { describe, expect, it } from 'vitest';
import type { TProperty } from './database';
import { optionColor } from './option-colors';

describe('optionColor function', () => {
	const select: TProperty = { name: 'Category', type: 'select', options: ['Writing', 'Money'] };

	it('should pick the same colour for an option every time, never default', () => {
		const colors = ['Writing', 'Money', 'Home', 'Fitness'].map((o) => optionColor(select, o));
		expect(colors).toEqual(
			['Writing', 'Money', 'Home', 'Fitness'].map((o) => optionColor(select, o))
		);
		expect(colors).not.toContain('default');
		expect(new Set(colors).size).toBeGreaterThan(1);
		expect(optionColor(select, ' writing ')).toBe(optionColor(select, 'Writing'));
	});

	it('should use a colour from database.yaml, also for status options', () => {
		expect(optionColor({ ...select, colors: { Money: 'default' } }, 'Money')).toBe('default');
		const status: TProperty = {
			name: 'Stage',
			type: 'status',
			options: ['Idea', 'Shipped'],
			groups: { Idea: 'todo', Shipped: 'done' },
			colors: { Shipped: 'purple' }
		};
		expect(optionColor(status, 'Shipped')).toBe('purple');
		expect(optionColor(status, 'Idea')).toBe(optionColor(select, 'Idea'));
	});
});
