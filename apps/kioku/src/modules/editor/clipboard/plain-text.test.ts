import { describe, expect, it } from 'vitest';
import { bulletsAsMarkdown } from './plain-text';

describe('bulletsAsMarkdown function', () => {
	it('should nest bullets by their indent, in tabs or spaces, beside numbers', () => {
		expect(bulletsAsMarkdown('• Fruit\n\t◦ Apples\n\t\t▪ Red\n\t◦ Pears\n•\tBread')).toBe(
			'- Fruit\n  - Apples\n    - Red\n  - Pears\n- Bread'
		);
		expect(bulletsAsMarkdown('1. Pack\n  • Tent\n2. Drive')).toBe('1. Pack\n   - Tent\n2. Drive');
	});

	it('should keep the lines around a list out of it, and an indented one in its item', () => {
		expect(bulletsAsMarkdown('To buy:\n• Milk\n  or oat\n• Eggs\nThanks')).toBe(
			'To buy:\n- Milk\n  or oat\n- Eggs\n\nThanks'
		);
	});

	it('should leave a text without bullets as it is', () => {
		expect(bulletsAsMarkdown('Milk\r\n  Eggs · 12')).toBe('Milk\r\n  Eggs · 12');
	});
});
