import { describe, expect, it } from 'vitest';
import { columnWidth, END_CELL, fittingColumns, nameWidth } from './column-widths';

describe('nameWidth function', () => {
	const measure = (text: string): number => text.length * 8;

	it('should fit the longest title between 160 and 320', () => {
		expect(nameWidth(['Budget spreadsheet', 'Race plan'], measure)).toBe(18 * 8 + 32);
		expect(nameWidth(['Run'], measure)).toBe(160);
		expect(nameWidth(['A title much longer than any column should be'], measure)).toBe(320);
		expect(nameWidth([], measure)).toBe(160);
	});
});

describe('fittingColumns function', () => {
	it('should show every column when they fit with the last cell', () => {
		const widths = ['status', 'multi_select', 'number', 'number', 'url'] as const;
		const total = widths.reduce((sum, type) => sum + columnWidth(type), 160);
		expect(fittingColumns(160, widths.map(columnWidth), total + END_CELL)).toBe(5);
	});

	it('should leave room for the "+N more" chip when some columns do not fit', () => {
		// Two columns and the 96px chip take 576 of 600
		expect(fittingColumns(200, [140, 140, 140, 140], 600)).toBe(2);
		expect(fittingColumns(200, [140, 140], 440)).toBe(1);
		expect(fittingColumns(300, [220], 320)).toBe(0);
	});
});
