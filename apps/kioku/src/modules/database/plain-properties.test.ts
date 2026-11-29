import { describe, expect, it } from 'vitest';
import { plainListValue, plainProperty, plainValue } from './plain-properties';

describe('plainProperty function', () => {
	it('should type a value by its YAML form', () => {
		const typeOf = (value: unknown): string => {
			const plain = plainProperty('x', value);
			return plain.kind === 'field' ? plain.property.type : plain.kind;
		};

		expect(typeOf(true)).toBe('checkbox');
		expect(typeOf(3)).toBe('number');
		expect(typeOf('2026-12-02')).toBe('date');
		expect(typeOf('draft')).toBe('text');
		expect(typeOf('https://example.com/a')).toBe('url');
		expect(typeOf('[[Garden plan]]')).toBe('links');
		expect(typeOf(['[[A]]', '[[B]]'])).toBe('links');
		expect(typeOf(['a', '[[B]]'])).toBe('list');
		expect(typeOf({ a: 1 })).toBe('other');
	});
});

describe('plainListValue function', () => {
	it('should split items at commas outside links and keep one item plain', () => {
		expect(plainListValue('a, b ,c', true)).toEqual(['a', 'b', 'c']);
		expect(plainListValue('[[One, two]], [[Three]]', true)).toEqual(['[[One, two]]', '[[Three]]']);
		expect(plainListValue('[[Only]]', false)).toBe('[[Only]]');
		expect(plainListValue(' , ', true)).toBeNull();
	});
});

describe('plainValue function', () => {
	it('should read numbers as numbers and the rest as text', () => {
		expect(plainValue('12')).toBe(12);
		expect(plainValue('2026-12-02')).toBe('2026-12-02');
		expect(plainValue('  ')).toBeNull();
	});
});
