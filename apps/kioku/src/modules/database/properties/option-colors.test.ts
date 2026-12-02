import { describe, expect, it } from 'vitest';
import type { TProperty } from '../database';
import { optionColor } from './option-colors';

describe('optionColor function', () => {
	it('should show the color Rust gives an option, and a value that is no option in default', () => {
		const stage: TProperty = {
			name: 'Stage',
			type: 'select',
			options: ['Idea', 'Shipped'],
			optionColors: { Idea: 'yellow', Shipped: 'purple' }
		};

		expect(optionColor(stage, 'Shipped')).toBe('purple');
		expect(optionColor(stage, 'Someday')).toBe('default');
	});
});
