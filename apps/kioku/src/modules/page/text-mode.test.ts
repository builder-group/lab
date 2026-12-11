import { describe, expect, it } from 'vitest';
import { textCaret } from './text-mode';

describe('textCaret function', () => {
	const file =
		'---\nicon: 🌱\n---\n\n## Today\n\n- [ ] Call **Sam** about the van\n- [ ] Buy milk\n';

	it('should put the caret at the same place in the line of its block', () => {
		const at = textCaret(file, { text: 'Buy milk', offset: 3 });

		expect(file.slice(at)).toBe(' milk\n');
	});

	it('should find a block with marks by the text before the caret', () => {
		const at = textCaret(file, { text: 'Call Sam about the van', offset: 3 });

		expect(file.slice(at)).toMatch(/^l \*\*Sam\*\*/);
	});

	it('should put the caret at the start of the body without a caret in the editor', () => {
		expect(file.slice(textCaret(file, null))).toMatch(/^## Today/);
		expect(textCaret('No frontmatter\n', 'start')).toBe(0);
	});
});
