import { describe, expect, it } from 'vitest';
import {
	colorAttrsText,
	parseAttributes,
	pickColor,
	serializeAttributes,
	splitTrailingAttributes,
	toColorAttrs
} from './attributes';

describe('attributes', () => {
	describe('parseAttributes function', () => {
		it('should read key=value pairs, quoted values, ids and classes', () => {
			expect(parseAttributes('color=red icon="🌱 sprout" #intro .wide')).toEqual({
				values: { color: 'red', icon: '🌱 sprout' },
				tokens: ['#intro', '.wide']
			});
		});

		it("should read Pandoc's colour class as a colour", () => {
			expect(parseAttributes('.red')).toEqual({ values: { color: 'red' }, tokens: [] });
		});

		it('should refuse text that isn’t attributes, so it stays text', () => {
			expect(parseAttributes('5')).toBeNull();
			expect(parseAttributes('a b')).toBeNull();
			expect(parseAttributes('')).toBeNull();
		});
	});

	describe('serializeAttributes function', () => {
		it('should write colours first, then other keys and tokens as read', () => {
			const read = parseAttributes('#intro key=v background=gray .red');
			expect(read == null ? null : serializeAttributes(read)).toBe(
				'{color=red background=gray key=v #intro}'
			);
		});

		it('should quote values with spaces and write nothing for no attributes', () => {
			expect(serializeAttributes({ values: { icon: 'a b' }, tokens: [] })).toBe('{icon="a b"}');
			expect(serializeAttributes({ values: {}, tokens: [] })).toBe('');
		});
	});

	describe('splitTrailingAttributes function', () => {
		it('should take attributes after a space at the end of a line', () => {
			expect(splitTrailingAttributes('Title {color=blue}')).toEqual({
				text: 'Title',
				attributes: { values: { color: 'blue' }, tokens: [] }
			});
		});

		it('should leave a span’s attributes and plain braces to the text', () => {
			expect(splitTrailingAttributes('[red]{color=red}')).toBeNull();
			expect(splitTrailingAttributes('Costs {5}')).toBeNull();
		});
	});

	describe('editor attrs', () => {
		it('should keep unknown keys through the editor and write colours first', () => {
			const attrs = { ...toColorAttrs(parseAttributes('key=v background=gray #id')) };
			expect(attrs).toEqual({ color: null, background: 'gray', attributes: 'key=v #id' });
			expect(colorAttrsText(pickColor(attrs, 'color', 'red'))).toBe('{color=red key=v #id}');
			expect(colorAttrsText(pickColor(attrs, 'color', 'default'))).toBe('{key=v #id}');
		});
	});
});
