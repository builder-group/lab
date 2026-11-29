import { describe, expect, it } from 'vitest';
import { textChanges, type TTextChange } from './text-changes';

function apply(text: string, changes: TTextChange[]): string {
	// Offsets are into the old text, so apply from the end
	return [...changes]
		.reverse()
		.reduce((out, c) => out.slice(0, c.from) + c.insert + out.slice(c.to), text);
}

describe('textChanges function', () => {
	it('should turn the old text into the new one', () => {
		const cases: [string, string][] = [
			['', 'New\n'],
			['Old\n', ''],
			['a\nb\nc\n', 'a\nB\nc\n'],
			['a\nb\nc\n', 'x\nb\ny\n'],
			['a\nb', 'a\nb\nc'],
			['\nb\n', 'a\nb\n'],
			['---\nStatus: Draft\n---\nBody\r\n', '---\nStatus: Done\n---\nBody\r\nMore\r\n'],
			['same', 'same']
		];
		for (const [before, after] of cases) {
			expect(apply(before, textChanges(before, after))).toBe(after);
		}
	});

	it('should leave the lines both texts share out of the changes', () => {
		const before = 'Intro\n\nMiddle\n\nOutro\n';
		const after = 'Intro, changed\n\nMiddle\n\nOutro and more\n';
		const changes = textChanges(before, after);

		expect(changes).toHaveLength(2);
		// The caret in "Middle" is outside both
		const middle = before.indexOf('Middle');
		expect(changes.every((c) => c.to <= middle || c.from > middle + 'Middle'.length)).toBe(true);
	});
});
