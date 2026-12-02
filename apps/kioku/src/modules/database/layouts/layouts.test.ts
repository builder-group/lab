import { describe, expect, it } from 'vitest';
import { VIEW_TYPES } from '@/environment';
import { layoutOf, LAYOUTS } from '.';

describe('LAYOUTS', () => {
	it('should have one layout for each of Rust’s view types, in their order', () => {
		expect(LAYOUTS.map((layout) => layout.type)).toEqual([...VIEW_TYPES]);
	});

	it('should show a view without a type as a table', () => {
		expect(layoutOf({}).type).toBe('table');
	});
});
