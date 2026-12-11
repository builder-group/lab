// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { BlockRegistry } from '../spec/registry';
import { crateHost } from '../testing/crate-host';
import { openEditor } from '../testing/test-editor';
import { htmlToBlocks } from './from-html';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

// The pages copied in `tests/e2e/fixtures/paste`, which the paste e2e test pastes too; tests run from the app's folder
function fixture(name: string): string {
	return fs.readFileSync(path.resolve('tests/e2e/fixtures/paste', name), 'utf8');
}

// The blocks of `html` as the page's Markdown, written by the engine as a paste's blocks are saved
async function written(html: string): Promise<string> {
	const editor = await openEditor('', { host, registry });
	const { view } = editor;
	const blocks = htmlToBlocks(html, registry);
	view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, blocks));
	return editor.saved();
}

describe('htmlToBlocks function', () => {
	it('should keep a Wikipedia paragraph’s bold and links, and its nested list', async () => {
		expect(await written(fixture('wikipedia.html'))).toBe(
			[
				'**Marble runs** are toys made of [tracks](https://en.wikipedia.org/wiki/Track_(toy)) along which marbles roll.[1] Common parts include:',
				'',
				'- [Funnels](https://en.wikipedia.org/wiki/Funnel), which slow a marble down',
				'- Spirals and *half-pipes*',
				'  - Lifts, worked by hand',
				''
			].join('\n')
		);
	});

	it('should keep a GitHub README’s heading, code, quote, to-dos and table, and nothing that runs', async () => {
		expect(await written(fixture('github-readme.html'))).toBe(
			[
				'## Installation',
				'',
				'Install it with `npm`, then read [the docs](https://example.com/docs):',
				'',
				'```shell',
				'npm install marble-run',
				'```',
				'',
				'> **Note**\\',
				'> Needs Node 20 or later.',
				'',
				'- [x] Tracks',
				'- [ ] Lifts',
				'',
				'| Part | Size |',
				'| --- | --- |',
				'| Funnel | `40mm` |',
				'',
				'Read more',
				''
			].join('\n')
		);
	});

	it('should keep text that reads as Markdown syntax as text', async () => {
		const html = '<p>1. not a list, # not a heading, *not* emphasis</p><p>- nor an item</p>';
		const text = await written(html);
		const read = await host.parse(text);
		expect(read.blocks.map((block) => block.type)).toEqual(['paragraph', 'paragraph']);
		expect(htmlToBlocks(html, registry).map((block) => block.textContent)).toEqual([
			'1. not a list, # not a heading, *not* emphasis',
			'- nor an item'
		]);
	});

	it('should keep the empty lines between blocks, and none at the ends', async () => {
		const html = '<br><p>One</p><p><br></p><p>Two</p><br><ul><li>Item</li></ul><p><br></p>';
		expect(await written(html)).toBe('One\n\n\nTwo\n\n\n- Item\n');
	});

	it('should make a web image alone an image block, and keep no other image', () => {
		const blocks = htmlToBlocks(
			'<p><img src="https://example.com/tide.png" alt="Tide"></p><p>See <img src="tracking.gif" alt="chart"></p>',
			registry
		);
		expect(
			blocks.map((block) => [block.attrs['kind'], block.attrs['data']['src'] ?? null])
		).toEqual([
			['image', 'https://example.com/tide.png'],
			['text', null]
		]);
		expect(blocks[1]?.textContent).toBe('See chart');
	});
});
