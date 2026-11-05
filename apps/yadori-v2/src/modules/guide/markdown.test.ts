import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, splitFrontMatter } from './markdown';

describe('parseMarkdown function', () => {
	it('should read headings, paragraphs, lists and fences', () => {
		const blocks = parseMarkdown('# Title\n\nOne line\nand more.\n\n- a\n- b\n\n```formula\nΔV = I · R\n```\n\n## Next\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n');
		expect(blocks.map((block) => block.type)).toEqual(['heading', 'paragraph', 'list', 'code', 'heading', 'table']);
		expect(blocks[3]).toEqual({ type: 'code', language: 'formula', text: 'ΔV = I · R' });
	});
});

describe('parseInline function', () => {
	it('should read code, strong, emphasis and links', () => {
		expect(parseInline('a `b` **c** *d* [e](https://x.test)').map((inline) => inline.type)).toEqual(['text', 'code', 'text', 'strong', 'text', 'em', 'text', 'link']);
	});

	it('should keep only web and guide links, leaving anything else as plain text', () => {
		expect(parseInline('[x](guide:voltage-drop)')[0]?.type).toBe('link');
		expect(parseInline('[x](javascript:alert)')[0]).toEqual({ type: 'text', text: 'x' });
		expect(parseInline('[x](file:///etc/passwd)')[0]).toEqual({ type: 'text', text: 'x' });
	});
});

describe('splitFrontMatter function', () => {
	it('should read the group and leave the body', () => {
		expect(splitFrontMatter('---\ngroup: Materials\n---\n\n# Title\n')).toEqual({ meta: { group: 'Materials' }, body: '\n# Title\n' });
	});

	it('should treat text with no front matter as all body', () => {
		expect(splitFrontMatter('# Title')).toEqual({ meta: {}, body: '# Title' });
	});
});
