import type { Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { remarkMath } from './math-syntax';

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** The inline nodes of a one-paragraph text, as `type:value` */
function inline(text: string): string[] {
	const tree = processor.runSync(processor.parse(text), text) as Root;
	const paragraph = tree.children[0] as { children: { type: string; value?: string }[] };
	return paragraph.children.map((node) => `${node.type}:${node.value ?? ''}`);
}

describe('remarkMath function', () => {
	it('should leave prices as text', () => {
		expect(inline('Costs $5 and $10 per run')).toEqual(['text:Costs $5 and $10 per run']);
		expect(inline('From $5-$10, or $20')).toEqual(['text:From $5-$10, or $20']);
		expect(inline('A $ sign alone and $ x $')).toEqual(['text:A $ sign alone and $ x $']);
	});

	it('should read single-dollar math whose dollars touch it', () => {
		expect(inline('Where $p = 1 - q$ holds')).toEqual([
			'text:Where ',
			'inlineMath:p = 1 - q',
			'text: holds'
		]);
	});

	it('should find math after a price in the same line', () => {
		expect(inline('Costs $5, or $x$ each')).toEqual([
			'text:Costs $5, or ',
			'inlineMath:x',
			'text: each'
		]);
	});

	it('should keep formatting in text that a dollar didn’t open', () => {
		expect(inline('$5 and *more* $10')).toEqual(['text:$5 and ', 'emphasis:', 'text: $10']);
	});

	it('should read double-dollar math in text and remember its delimiter', () => {
		const text = 'Area $$a^2$$ and $b$';
		const tree = processor.runSync(processor.parse(text), text) as Root;
		const paragraph = tree.children[0] as { children: { type: string; delimiter?: string }[] };
		expect(paragraph.children.filter((n) => n.type === 'inlineMath')).toEqual([
			expect.objectContaining({ value: 'a^2', delimiter: '$$' }),
			expect.objectContaining({ value: 'b', delimiter: '$' })
		]);
	});

	it('should read a $$ block with its lines as written', () => {
		const text = '$$\nx = 1\n\\\\\ny = 2\n$$\n';
		const tree = processor.runSync(processor.parse(text), text) as Root;
		expect(tree.children).toEqual([
			expect.objectContaining({ type: 'math', value: 'x = 1\n\\\\\ny = 2' })
		]);
	});
});
