import type { Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { detailsOpenHtml, parseDetailsOpen } from './blocks/toggle/toggle';
import { blockRemarkPlugins, filterBlocks } from './registry';

// The blocks' syntax, then links, as the editor reads Markdown
const processor = unified().use(remarkParse).use(remarkGfm).use(blockRemarkPlugins());

function parse(text: string): Root {
	return processor.runSync(processor.parse(text)) as Root;
}

/** The tree without positions, to compare shapes */
function shape(node: unknown): unknown {
	return JSON.parse(
		JSON.stringify(node, (key, value: unknown) => (key === 'position' ? undefined : value))
	);
}

describe('block remark plugins', () => {
	it('should read a callout’s kind, title and body', () => {
		const [callout] = parse('> [!tip] Water early\n> Before the sun is up.\n>\n> - one\n').children;
		expect(shape(callout)).toEqual({
			type: 'callout',
			kind: 'tip',
			fold: '',
			meta: '',
			titled: true,
			attributes: null,
			children: [
				{ type: 'paragraph', children: [{ type: 'text', value: 'Water early' }] },
				{ type: 'paragraph', children: [{ type: 'text', value: 'Before the sun is up.' }] },
				expect.objectContaining({ type: 'list' })
			]
		});
	});

	it('should read a callout without a title and leave plain quotes alone', () => {
		const [callout, quote] = parse('> [!WARNING]\n> Hot.\n\n> Just a quote\n').children;
		expect(callout).toMatchObject({ type: 'callout', kind: 'WARNING', titled: false });
		expect(quote?.type).toBe('blockquote');
	});

	it('should group a toggle with its body, nested ones too', () => {
		const tree = parse(
			'<details><summary>Outer &amp; more</summary>\n\nBody\n\n<details open>\n<summary>Inner</summary>\n\nDeep\n\n</details>\n\n</details>\n\nAfter\n'
		);
		expect(tree.children.map((c) => c.type)).toEqual(['details', 'paragraph']);
		const outer = tree.children[0] as unknown as { summary: string; children: { type: string }[] };
		expect(outer.summary).toBe('Outer & more');
		expect(outer.children.map((c) => c.type)).toEqual(['paragraph', 'details']);
		expect(outer.children[1]).toMatchObject({ summary: 'Inner', open: true });
	});

	it('should leave an unclosed toggle as html', () => {
		expect(parse('<details><summary>T</summary>\n\nBody\n').children[0]?.type).toBe('html');
	});

	it('should read fences that are blocks of their own before code, and keep other code', () => {
		const tree = parse(
			'```kioku-view\ndatabase: Notes\n```\n\n```mermaid\ngraph TD\n```\n\n```yaml\na: 1\n```\n'
		);
		expect(shape(tree.children)).toEqual([
			{ type: 'kiokuFence', name: 'kioku-view', value: 'database: Notes' },
			{ type: 'kiokuFence', name: 'mermaid', value: 'graph TD' },
			expect.objectContaining({ type: 'code', lang: 'yaml' })
		]);
	});

	it('should split wikilinks out of text but not out of code', () => {
		const [paragraph] = parse('See [[Garden plan|the garden]] and `[[not a link]]`.').children;
		expect(shape(paragraph)).toEqual({
			type: 'paragraph',
			children: [
				{ type: 'text', value: 'See ' },
				{ type: 'wikiLink', value: 'Garden plan|the garden' },
				{ type: 'text', value: ' and ' },
				{ type: 'inlineCode', value: '[[not a link]]' },
				{ type: 'text', value: '.' }
			]
		});
	});

	it('should write a toggle’s opening tag so it reads back the same', () => {
		const html = detailsOpenHtml('A <b> & c', true);
		expect(html).toBe('<details open><summary>A &lt;b&gt; &amp; c</summary>');
		expect(parseDetailsOpen(html)).toEqual({ summary: 'A <b> & c', open: true, attributes: null });
		const coloured = detailsOpenHtml('More', false, '{color=blue}');
		expect(coloured).toBe('<details><summary>More {color=blue}</summary>');
		expect(parseDetailsOpen(coloured)).toEqual({
			summary: 'More',
			open: false,
			attributes: { values: { color: 'blue' }, tokens: [] }
		});
	});

	it('should read spans across formatting and leave brackets without attributes as text', () => {
		const [paragraph] = parse('[**a** b]{color=red} [c] [[Page]]{x}').children;
		expect(shape(paragraph)).toEqual({
			type: 'paragraph',
			children: [
				{
					type: 'kiokuSpan',
					attributes: { values: { color: 'red' }, tokens: [] },
					children: [
						{ type: 'strong', children: [{ type: 'text', value: 'a' }] },
						{ type: 'text', value: ' b' }
					]
				},
				{ type: 'text', value: ' [c] ' },
				{ type: 'wikiLink', value: 'Page' },
				{ type: 'text', value: '{x}' }
			]
		});
	});
});

describe('filterBlocks function', () => {
	it('should offer every block in the menu without a query', () => {
		const ids = filterBlocks('').map((block) => block.id);
		expect(ids).toEqual(
			expect.arrayContaining(['text', 'h1', 'todo', 'callout', 'view', 'page-link'])
		);
	});

	it('should rank names that start with the query first', () => {
		const ids = filterBlocks('to').map((block) => block.id);
		expect(ids.slice(0, 2)).toEqual(['todo', 'toggle']);
	});

	it('should match other words, keywords and Markdown shortcuts', () => {
		expect(filterBlocks('list')[0]?.id).toBe('bullet');
		expect(filterBlocks('database')[0]?.id).toBe('view');
		expect(filterBlocks('---')[0]?.id).toBe('divider');
		expect(filterBlocks('zzz')).toEqual([]);
	});
});
