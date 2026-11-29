import { describe, expect, it } from 'vitest';
import { readCalloutLine } from './callout-line';

describe('readCalloutLine function', () => {
	it('should read the emoji, colours and markup around a title', () => {
		const line = '> [!note] Lent out {background=red icon=🌱}';
		const look = readCalloutLine(line);
		expect(look).toMatchObject({ icon: '🌱', background: 'red', color: null });
		expect(line.slice(look?.prefix, line.length - (look?.suffix ?? 0))).toBe('Lent out');
	});

	it('should take the whole line as markup without a title', () => {
		const line = '> [!tip] {color=blue}';
		expect(readCalloutLine(line)).toEqual({
			icon: '✅',
			color: 'blue',
			background: null,
			prefix: '> [!tip] '.length,
			suffix: '{color=blue}'.length
		});
	});

	it("should read Obsidian's colour and leave other lines alone", () => {
		expect(readCalloutLine('> [!warning|green] Careful')).toMatchObject({
			icon: '⚠️',
			background: 'green',
			suffix: 0
		});
		expect(readCalloutLine('> A plain quote')).toBeNull();
	});
});
