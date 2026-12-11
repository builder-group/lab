import { describe, expect, it } from 'vitest';
import { frozenColumns } from './column-widths';

describe('frozenColumns function', () => {
	const widths = [200, 150, 150, 300];

	it('should freeze as many columns as leave one at its narrowest the room to scroll', () => {
		expect(frozenColumns(widths, 3, 700)).toBe(3);
		expect(frozenColumns(widths, 3, 500)).toBe(2);
		expect(frozenColumns(widths, 3, 300)).toBe(1);
		expect(frozenColumns(widths, 3, 280)).toBe(0);
	});

	it('should freeze every column asked for, and no more than there are, where the table fits', () => {
		expect(frozenColumns(widths, 9, 800)).toBe(4);
		expect(frozenColumns(widths, 0, 800)).toBe(0);
	});
});
