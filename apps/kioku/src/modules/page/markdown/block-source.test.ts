import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { blockLines, preserveBlocks, splitBlocks } from './block-source';

// Stands in for the editor: Milkdown serializes through remark-stringify, normalizing the same way
const normalizer = unified()
	.use(remarkParse)
	.use(remarkGfm)
	.use(remarkStringify, { bullet: '-', fences: true });

function normalize(text: string): string {
	return String(normalizer.processSync(text));
}

/** What saving writes when the person turns `from` into `to` in the editor */
function save(original: string, from: string, to: string): string {
	expect(original).toContain(from);
	return preserveBlocks(original, normalize(original), normalize(original.replace(from, to)));
}

const PAGE = `Intro paragraph with *emphasis* and a [[Wiki link]].

* star list
* second item

| a | b |
|---|:-:|
| 1 | 2 |

<div align="center">html stays</div>

\`\`\`kioku-view
database: Daily Tracking
filter:
  - property: Week
    contains: this
\`\`\`

> [!note] Callout title
> Callout body

<details><summary>Toggle</summary>

Hidden text

</details>

Last paragraph.
`;

describe('preserveBlocks function', () => {
	it('should return the original text when nothing was edited', () => {
		expect(preserveBlocks(PAGE, normalize(PAGE), normalize(PAGE))).toBe(PAGE);
	});

	it('should keep every block but the edited paragraph byte-identical', () => {
		const result = save(PAGE, 'Last paragraph.', 'Last paragraph, edited.');
		expect(result).toBe(PAGE.replace('Last paragraph.', 'Last paragraph, edited.'));
	});

	it('should keep `*` lists, tables, html, views, callouts and toggles when another block changes', () => {
		const result = save(PAGE, 'Intro paragraph with', 'Opening paragraph with');
		expect(result).toContain('* star list\n* second item');
		expect(result).toContain('| a | b |\n|---|:-:|\n| 1 | 2 |');
		expect(result).toContain('<div align="center">html stays</div>');
		expect(result).toContain(
			'```kioku-view\ndatabase: Daily Tracking\nfilter:\n  - property: Week'
		);
		expect(result).toContain('> [!note] Callout title\n> Callout body');
		expect(result).toContain('<details><summary>Toggle</summary>\n\nHidden text\n\n</details>');
		expect(result.slice(result.indexOf('* star list'))).toBe(
			PAGE.slice(PAGE.indexOf('* star list'))
		);
	});

	it('should write only the edited list in the editor style', () => {
		const result = save(PAGE, '* second item', '* second item changed');
		expect(result).toContain('- star list\n- second item changed');
		expect(result).toContain('| a | b |\n|---|:-:|');
		expect(result.startsWith('Intro paragraph with *emphasis* and a [[Wiki link]].\n\n')).toBe(
			true
		);
	});

	it('should keep trailing newlines and spacing between unedited blocks', () => {
		const original = 'One\n\n\n\nTwo\n\nThree\n\n\n';
		const result = save(original, 'Three', 'Three!');
		expect(result).toBe('One\n\n\n\nTwo\n\nThree!\n\n\n');
	});

	it('should keep a file without a trailing newline as it is', () => {
		const original = 'Alpha\n\n* beta';
		expect(save(original, 'Alpha', 'Alpha 2')).toBe('Alpha 2\n\n* beta');
	});

	it('should place added and removed blocks between the original ones', () => {
		const original = 'First\n\n* a\n* b\n\nLast\n';
		const added = preserveBlocks(
			original,
			normalize(original),
			normalize('First\n\nNew one\n\n* a\n* b\n\nLast\n')
		);
		expect(added).toBe('First\n\nNew one\n\n* a\n* b\n\nLast\n');
		const removed = preserveBlocks(original, normalize(original), normalize('First\n\nLast\n'));
		expect(removed).toBe('First\n\nLast\n');
	});

	it('should keep a moved block as written', () => {
		const original = 'First\n\n* a\n* b\n\nLast\n';
		const moved = preserveBlocks(
			original,
			normalize(original),
			normalize('First\n\nLast\n\n* a\n* b\n')
		);
		expect(moved).toBe('First\n\nLast\n\n* a\n* b\n');
	});

	it('should write a new page as the editor wrote it', () => {
		expect(preserveBlocks('', '', 'Hello\n')).toBe('Hello\n');
	});

	it('should fall back to the edited text when the blocks do not line up', () => {
		// Two lists with different markers become one list once both use `-`
		const original = '* a\n\n- b\n\nText\n';
		const edited = '- a\n- b\n\nText changed\n';
		expect(preserveBlocks(original, normalize(original), edited)).toBe(edited);
	});
});

describe('splitBlocks function', () => {
	it('should count a toggle with its body as one block', () => {
		const blocks = splitBlocks('<details><summary>T</summary>\n\nBody\n\n</details>\n\nAfter\n');
		expect(blocks.map((b) => b.type)).toEqual(['details', 'paragraph']);
	});
});

describe('blockLines function', () => {
	const text = 'Intro\n\n* Milk\n* Eggs\n  more\n\nLast one\n';
	const blocks = (top: number, count: number, firstLine = '') => ({
		markdown: '',
		top,
		count,
		total: 3,
		firstLine
	});

	it('should find top-level blocks by their index', () => {
		expect(blockLines(text, blocks(1, 2), '')).toEqual({ from: 3, to: 7 });
		expect(blockLines(text, blocks(2, 1), '')).toEqual({ from: 7, to: 7 });
	});

	it('should find a list item by its first line within its list', () => {
		expect(blockLines(text, blocks(1, 0, 'Eggs'), '- Eggs\n  more')).toEqual({ from: 4, to: 5 });
	});

	it('should look blocks up by their text when the blocks differ from the editor’s', () => {
		const other = { ...blocks(0, 1), total: 5 };
		expect(blockLines(text, other, 'Last one')).toEqual({ from: 7, to: 7 });
		expect(blockLines(text, other, 'Nowhere')).toBeNull();
	});
});
