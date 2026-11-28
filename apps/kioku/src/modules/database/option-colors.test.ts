import { describe, expect, it } from 'vitest';
import type { TProperty } from './database';
import { optionColor } from './option-colors';

describe('optionColor function', () => {
	const category: TProperty = {
		name: 'Category',
		type: 'multi_select',
		options: ['Writing', 'Fitness', 'Home', 'Money']
	};

	it('should pick the same colour for an option every time, never default', () => {
		const colors = ['Writing', 'Money', 'Home', 'Fitness'].map((o) => optionColor(category, o));
		expect(colors).toEqual(
			['Writing', 'Money', 'Home', 'Fitness'].map((o) => optionColor(category, o))
		);
		expect(colors).not.toContain('default');
		expect(optionColor(category, ' writing ')).toBe(optionColor(category, 'Writing'));
	});

	it('should spread names that are not options over the palette', () => {
		const loose: TProperty = { name: 'Tags', type: 'multi_select' };
		const names = ['Writing', 'Money', 'Home', 'Fitness', 'Travel', 'Office', 'Daily', 'Weekly'];
		expect(optionColor(loose, 'Writing')).not.toBe(optionColor(loose, 'Money'));
		expect(new Set(names.map((n) => optionColor(loose, n))).size).toBeGreaterThanOrEqual(6);
	});

	it('should give the options of one property different colours while the palette lasts', () => {
		const stage: TProperty = {
			name: 'Stage',
			type: 'select',
			options: ['Idea', 'Backlog', 'Planned', 'Researching', 'Building', 'Reviewing', 'Shipped']
		};
		const colors = (stage.options ?? []).map((o) => optionColor(stage, o));
		expect(new Set(colors).size).toBe(colors.length);
		expect(
			new Set(['Writing', 'Fitness', 'Home', 'Money'].map((o) => optionColor(category, o))).size
		).toBe(4);
	});

	it('should use a colour from database.yaml, also for status options, and leave it to that option', () => {
		expect(optionColor({ ...category, colors: { Money: 'default' } }, 'Money')).toBe('default');
		const status: TProperty = {
			name: 'Stage',
			type: 'status',
			options: ['Idea', 'Shipped'],
			groups: { Idea: 'todo', Shipped: 'done' },
			colors: { Shipped: 'purple' }
		};
		expect(optionColor(status, 'Shipped')).toBe('purple');
		const taken: TProperty = { ...category, colors: { Fitness: optionColor(category, 'Writing') } };
		expect(optionColor(taken, 'Writing')).not.toBe(optionColor(taken, 'Fitness'));
	});

	it('should colour a status option without `color:` by its group, like Notion', () => {
		const status: TProperty = {
			name: 'Status',
			type: 'status',
			options: ['Not started', 'In progress', 'Done'],
			groups: { 'Not started': 'todo', 'In progress': 'doing', 'Done': 'done' }
		};
		expect((status.options ?? []).map((o) => optionColor(status, o))).toEqual([
			'gray',
			'blue',
			'green'
		]);
	});
});
