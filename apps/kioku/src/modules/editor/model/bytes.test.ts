import { describe, expect, it } from 'vitest';
import { byteLength, lineEndFrom, lineStartAt, sliceBytes, spanText } from './bytes';

describe('byte offsets', () => {
	// `Über 🌱` takes 2 bytes for Ü and 4 for the emoji, so its bytes and UTF-16 units differ
	const text = 'Über 🌱\n\n- Pack\n';

	it('should slice a span by bytes, not UTF-16 units', () => {
		// Prepare
		const start = byteLength('Über 🌱\n\n');

		// Act
		const item = spanText(text, [start, start + 6]);

		// Assert
		expect(item).toBe('- Pack');
		expect(sliceBytes(text, 0, byteLength('Über'))).toBe('Über');
	});

	it('should find line starts and ends by bytes', () => {
		const start = byteLength('Über 🌱\n\n');
		expect(lineStartAt(text, start + 3)).toBe(start);
		expect(lineEndFrom(text, 0)).toBe(byteLength('Über 🌱'));
		expect(lineEndFrom('one line', 0)).toBe(-1);
	});

	it('should keep a U+FEFF at the start of a slice', () => {
		const text = '\uFEFFTitle\n\uFEFFword\n';
		expect(sliceBytes(text, 0, byteLength('\uFEFFTitle'))).toBe('\uFEFFTitle');
		expect(sliceBytes(text, byteLength('\uFEFFTitle\n'))).toBe('\uFEFFword\n');
	});

	it('should take ASCII text as it is', () => {
		expect(sliceBytes('- Pack\n', 2, 6)).toBe('Pack');
		expect(byteLength('- Pack\n')).toBe(7);
		expect(lineStartAt('a\nb', 2)).toBe(2);
	});
});
