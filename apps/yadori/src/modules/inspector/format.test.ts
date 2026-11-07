import { describe, expect, it } from 'vitest';
import { formatFactValue, formatMoney, formatQuantity, formatSize, formatWorkingExact, formatWorkingValue, humanise, parseMoneyInput, parseNumberInput, parseSizeInput, roundFiguresInText } from './format';

describe('format', () => {
	it('should show money with a symbol, and drop cents only when asked and none are there', () => {
		expect(formatMoney(1289, 'EUR')).toBe('€ 1,289.00');
		expect(formatMoney(14.4, 'USD')).toBe('$ 14.40');
		expect(formatMoney(5, 'SEK')).toBe('SEK 5.00');
	});

	it('should show a quantity with its unit unless it counts pieces', () => {
		expect(formatQuantity(4, 'piece')).toBe('4');
		expect(formatQuantity(12, 'm2')).toBe('12 m²');
	});

	it('should say unknown rather than a number for a missing fact', () => {
		expect(formatFactValue(null)).toBe('unknown');
		expect(formatFactValue(6, 'mm2')).toBe('6 mm²');
		expect(formatFactValue(true)).toBe('Yes');
	});

	it('should give no size until width and height are both known', () => {
		const fact = (value: number) => ({ value, unit: 'mm', source: null });
		expect(formatSize(null)).toBeNull();
		expect(formatSize({ width: fact(10), height: null, depth: null })).toBeNull();
		expect(formatSize({ width: fact(130), height: fact(100), depth: fact(54) })).toBe('130 × 100 × 54 mm');
	});

	it('should turn IDs into sentence case', () => {
		expect(humanise('nominalVoltage')).toBe('Nominal voltage');
		expect(humanise('fresh-water')).toBe('Fresh water');
		expect(humanise('current24V')).toBe('Current 24 V');
		expect(humanise('acVoltage')).toBe('AC voltage');
	});
});

describe('parseNumberInput function', () => {
	it('should read either decimal style', () => {
		expect(parseNumberInput('12.5')).toBe(12.5);
		expect(parseNumberInput('12,5')).toBe(12.5);
		expect(parseNumberInput('1,289.50')).toBe(1289.5);
		expect(parseNumberInput('1.289,50')).toBe(1289.5);
		expect(parseNumberInput('1,289')).toBe(1289);
	});

	it('should read three digits after a dot as thousands only for money', () => {
		expect(parseNumberInput('1.289')).toBe(1.289);
		expect(parseNumberInput('1.289', true)).toBe(1289);
	});

	it('should refuse what is not a number', () => {
		expect(parseNumberInput('')).toBeNull();
		expect(parseNumberInput('abc')).toBeNull();
		expect(parseNumberInput('1-2')).toBeNull();
	});
});

describe('parseMoneyInput function', () => {
	it('should read a currency by symbol or code, and leave it null when not said', () => {
		expect(parseMoneyInput('12,50')).toEqual({ amount: 12.5, currency: null });
		expect(parseMoneyInput('€12.50')).toEqual({ amount: 12.5, currency: 'EUR' });
		expect(parseMoneyInput('$ 9')).toEqual({ amount: 9, currency: 'USD' });
		expect(parseMoneyInput('12.50 sek')).toEqual({ amount: 12.5, currency: 'SEK' });
		expect(parseMoneyInput('cheap')).toBeNull();
	});
});

describe('parseSizeInput function', () => {
	it('should read two or three sizes in several spellings', () => {
		expect(parseSizeInput('130 x 100')).toEqual({ width: 130, height: 100, depth: null });
		expect(parseSizeInput('130×100×54 mm')).toEqual({ width: 130, height: 100, depth: 54 });
		expect(parseSizeInput('130, 100')).toEqual({ width: 130, height: 100, depth: null });
	});

	it('should refuse anything else', () => {
		expect(parseSizeInput('130')).toBeNull();
		expect(parseSizeInput('a x b')).toBeNull();
		expect(parseSizeInput('0 x 10')).toBeNull();
	});
});

describe('rounding figures that were worked out', () => {
	it('should round to what a figure can mean, by its unit', () => {
		expect(roundFiguresInText('carries 53.117 A')).toBe('carries 53 A');
		expect(roundFiguresInText('is 67.43 mm2, where 134.86 mm2')).toBe('is 67 mm², where 135 mm²');
		expect(roundFiguresInText('a drop of 2.64 % on 12.8 V')).toBe('a drop of 2.6 % on 12.8 V');
		expect(roundFiguresInText('a 7.5 A fuse')).toBe('a 7.5 A fuse');
	});

	it('should leave what is not a figure with a unit', () => {
		expect(roundFiguresInText('MultiPlus 24/3000/70-32 at 0.707')).toBe('MultiPlus 24/3000/70-32 at 0.707');
	});

	it('should round a working value and keep the worked-out one for the working', () => {
		expect(formatWorkingValue({ name: 'capacity', value: 53.117, unit: 'A' })).toBe('53 A');
		expect(formatWorkingExact({ name: 'capacity', value: 53.117, unit: 'A' })).toBe('53.12 A');
	});
});
