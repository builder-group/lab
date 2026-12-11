// @vitest-environment happy-dom
import type { Node } from 'prosemirror-model';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '.';
import { PageSource } from '../model/page-source';
import { blockAttrs } from '../model/schema';
import { BlockRegistry } from '../spec/registry';
import { crateHost } from '../testing/crate-host';
import { openEditor } from '../testing/test-editor';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

const PAGE = [
	'Costs \\$5 and \\$10, where $p = 1 - q$, on @2026-12-02 in [[Garden plan#Beds|beds]].',
	'',
	'Water [early]{color=red .note} and ==daily==.',
	'',
	'```ts',
	'const a = 1;',
	'```',
	'',
	'```mermaid',
	'graph TD',
	'```',
	'',
	'$$',
	'E = mc^2',
	'$$',
	'',
	'| a | b |',
	'| - | - |',
	'| 1 | 2 |',
	'',
	'![photo](Trip%20%26%20Notes/photo%201.png "At dawn")',
	'',
	'```kioku.view@1',
	'database: Notes',
	'view: Inbox',
	'```',
	'',
	'3. Third',
	'4. Fourth',
	''
].join('\n');

describe('built-in blocks', () => {
	it('should read every block by its spec and change only the edited line of a page', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		page.caret('Fourth');
		page.type('!');

		// Assert
		expect(page.kinds()).toEqual([
			'text',
			'text',
			'code',
			'mermaid',
			'math',
			'table',
			'image',
			'view',
			'numbered',
			'numbered'
		]);
		expect((await page.part('image')).attrs).toMatchObject({
			src: 'Trip%20%26%20Notes/photo%201.png',
			alt: 'photo',
			title: 'At dawn'
		});
		expect((await page.inline('date')).start).toBe('2026-12-02');
		expect((await page.inline('math')).value).toBe('p = 1 - q');
		expect(await page.saved()).toBe(PAGE.replace('Fourth', 'Fourth!'));
	});

	it('should keep every other block byte for byte, in the forms other apps write, when one line changes', async () => {
		// Prepare
		const original = [
			'Intro with *stars* and __underscores__.',
			'',
			'* star item',
			'* another',
			'',
			'| a | b |',
			'|---|---|',
			'| 1 | 2 |',
			'',
			'<div align="center">html</div>',
			'',
			'```kioku.view@1',
			'database: Reading list',
			'```',
			'',
			'Edit me here.',
			'',
			''
		].join('\n');
		const page = await open(original);

		// Act
		page.caret('Edit me here.');
		page.type(' Done');

		// Assert
		expect(await page.saved()).toBe(original.replace('Edit me here.', 'Edit me here. Done'));
	});

	it('should read an embed alone on its line as a synced block’s copy, and keep an empty synced block’s line for typing', async () => {
		// Prepare: embeds of a block and a page, embeds that are no block of their own, and an empty original
		const original = [
			'![[van/wiring#^fuses]]',
			'',
			'![[van/wiring]]',
			'',
			'See ![[van/wiring]] here.',
			'',
			'![[van/photo.png]]',
			'',
			':::synced ^empty',
			':::',
			'',
			'Edit me.',
			''
		].join('\n');
		const page = await open(original);

		// Act
		page.caret('Edit me.');
		page.type('!');

		// Assert
		expect(page.kinds()).toEqual(['embedded', 'embedded', 'text', 'text', 'synced', 'text']);
		expect((await page.part('embedded')).attrs).toMatchObject({
			target: 'van/wiring',
			block: 'fuses'
		});
		expect((await page.part('embedded', 1)).attrs).toMatchObject({
			target: 'van/wiring',
			block: ''
		});
		expect(await page.saved()).toBe(original.replace('Edit me.', 'Edit me.!'));
	});

	it('should hide a leading heading that is the page’s title and keep its bytes as the text is edited', async () => {
		// Prepare: a README from another tool, whose `# ` line is its title (the format's COMPATIBILITY, "Titles"), as
		// Rust's `isHeadingTitle` tells the page view
		const original = '# Project\n\nInstall with `make`.\n';
		const page = await openEditor(original, { host, registry, isHeadingTitle: () => true });

		// Act
		page.caret('Install with');
		page.type(' care,');

		// Assert: the title isn't a block, and stays as written
		expect(page.kinds()).toEqual(['text']);
		expect(await page.saved()).toBe('# Project\n\nInstall with care, `make`.\n');
	});

	it('should write changed inline atoms and color spans, keeping the rest of their line', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		(await page.inline('date')).onChange({ start: '2026-12-03', end: null });
		(await page.inline('math')).onChange('p = q');
		page.color('daily', { background: 'yellow' });

		// Assert
		expect(await page.saved()).toBe(
			PAGE.replace('$p = 1 - q$', '$p = q$')
				.replace('@2026-12-02', '@2026-12-03')
				.replace('==daily==', '[==daily==]{background=yellow}')
		);
	});

	it('should write a page link, date and equation typed into a line', async () => {
		// Prepare
		const page = await open('See\n');

		// Act
		page.caret('See');
		page.type(' [[');
		page.choose('wiki_link', 'Welcome');
		page.type('on @');
		page.choose('date_mention', '2026-12-09');
		page.type('or $$x^2$$ and red');
		page.color('red', { color: 'red' });

		// Assert
		expect(await page.saved()).toBe(
			'See [[Welcome]] on @2026-12-09 or $x^2$ and [red]{color=red}\n'
		);
	});

	it('should make a page link of `[[…]]` typed by hand, read by the engine with its heading and label', async () => {
		// Prepare
		const page = await open('See\n');

		// Act
		page.caret('See');
		page.type(' [[Garden plan#Beds|my beds]] and');

		// Assert
		await expect.poll(() => page.saved()).toBe('See [[Garden plan#Beds|my beds]] and\n');
		expect(page.view.state.doc.textContent).not.toContain('[[');
	});

	it('should write what parts change: code, an image’s file and a database view’s settings', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		page.caret('E = mc^2');
		page.type(' + 1');
		(await page.part('image')).setAttrs({ src: 'b.png' });
		(await page.part('view')).setSource('database: Notes\n');

		// Assert
		expect(await page.saved()).toBe(
			PAGE.replace('E = mc^2', 'E = mc^2 + 1')
				.replace('Trip%20%26%20Notes/photo%201.png', 'b.png')
				.replace('database: Notes\nview: Inbox\n', 'database: Notes\n')
		);
	});

	it('should read an image’s width from its attributes and write a resized one after the image', async () => {
		// Prepare
		const text = 'Intro\n\n![Beds](Garden/beds.png) {width=320}\n';
		const page = await open(text);
		const image = await page.part('image');

		// Act
		image.setAttrs({ width: 480 });

		// Assert
		expect(image.attrs['width']).toBe(320);
		expect(await page.saved()).toBe(text.replace('{width=320}', '{width=480}'));
	});

	it('should read Obsidian’s `[!note|red]` as the callout’s color and write a new color in the same form', async () => {
		// Prepare
		const text = 'Intro\n\n> [!note|red] Careful {icon=🔥}\n> Hot pans.\n';
		const page = await open(text);
		const callout = await page.part('callout');

		// Act
		callout.setAttrs({ background: 'blue' });

		// Assert
		expect(callout.attrs['background']).toBe('red');
		expect(await page.saved()).toBe(text.replace('[!note|red]', '[!note|blue]'));
	});

	it('should curl typed quotes as Notion does, but never in code or an equation being typed', async () => {
		// Prepare
		const text = 'Said\n\n```\nx\n```\n\nCost\n';
		const page = await open(text);

		// Act
		page.caret('Said');
		page.type(' "quoted" it\'s');
		page.caret('x');
		page.type(' = "y"');
		page.caret('Cost');
		page.type(' $a "b');

		// Assert
		expect(await page.saved()).toBe('Said “quoted” it’s\n\n```\nx = "y"\n```\n\nCost $a "b\n');
	});

	it('should make a code block Mermaid when its language is set to mermaid', async () => {
		// Prepare
		const page = await open('```\ngraph LR\n  A --> B\n```\n');

		// Act
		(await page.part('code')).setAttrs({ info: 'mermaid' });

		// Assert
		expect(page.kinds()).toEqual(['mermaid']);
		expect(await page.saved()).toBe('```mermaid\ngraph LR\n  A --> B\n```\n');
	});

	it('should write what a Mermaid diagram shows after its language, and nothing for Split', async () => {
		// Prepare
		const text = 'Intro\n\n```mermaid ^flow\ngraph LR\n  A --> B\n```\n';
		const page = await open(text);
		const diagram = await page.part('mermaid');

		// Act
		diagram.setAttrs({ show: 'preview' });
		const shown = await page.saved();
		diagram.setAttrs({ show: undefined });

		// Assert
		expect(shown).toBe(text.replace('mermaid ^flow', 'mermaid {show=preview} ^flow'));
		expect(await page.saved()).toBe(text);
	});

	it('should write new blocks the / menu makes in their Markdown forms', async () => {
		// Prepare
		const page = await open('Intro\n');

		// Act: each takes the place of the empty line typed below Intro, leaving one below it, but an equation
		page.caret('Intro');
		page.press('Enter');
		for (const id of ['table', 'view', 'image', 'math']) {
			page.caret();
			page.type('/');
			page.pick(id);
		}
		(await page.part('view')).setSource('database: Notes\n');
		(await page.part('image')).setAttrs({ src: 'a.png' });

		// Assert
		expect(await page.saved()).toBe(
			[
				'Intro',
				'',
				'|  |  |  |',
				'| --- | --- | --- |',
				'|  |  |  |',
				'|  |  |  |',
				'',
				'```kioku.view@1',
				'database: Notes',
				'```',
				'',
				'![](a.png)',
				'',
				'$$',
				'$$',
				''
			].join('\n')
		);
	});
});

describe('files, bookmarks and embeds', () => {
	const MEDIA = [
		'![Talk](Trip/talk.m4a "Day one")',
		'',
		'![report.pdf](Trip/report.pdf) {height=600}',
		'',
		'[Prices.zip](Trip/Prices.zip "Old prices")',
		'',
		'[Tide tables: a guide](https://example.com/tides "When it turns") {show=card  image="Trip/example.com tides.jpg" .kept}',
		'',
		'https://youtu.be/QEcGImetsBc {show=embed}',
		''
	].join('\n');

	it('should read audio, a PDF, a file with its caption, a bookmark and an embed, and save them untouched', async () => {
		// Prepare
		const page = await open(MEDIA);

		// Act
		page.caret();

		// Assert
		expect(page.kinds()).toEqual(['audio', 'pdf', 'file', 'bookmark', 'embed']);
		expect((await page.part('file')).attrs).toMatchObject({
			src: 'Trip/Prices.zip',
			name: 'Prices.zip',
			title: 'Old prices'
		});
		expect((await page.part('pdf')).attrs['height']).toBe(600);
		expect((await page.part('bookmark')).attrs).toMatchObject({
			src: 'https://example.com/tides',
			name: 'Tide tables: a guide',
			title: 'When it turns',
			image: 'Trip/example.com tides.jpg'
		});
		expect((await page.part('embed')).attrs).toMatchObject({
			src: 'https://youtu.be/QEcGImetsBc',
			name: ''
		});
		expect(await page.saved()).toBe(MEDIA);
	});

	it('should save a changed caption, height and preview in their forms', async () => {
		// Prepare
		const page = await open(MEDIA);

		// Act
		(await page.part('file')).setAttrs({ title: 'New prices' });
		(await page.part('pdf')).setAttrs({ height: undefined });
		(await page.part('bookmark')).setAttrs({ caption: 'Low tide, "springs" {most}' });
		(await page.part('embed')).setAttrs({ name: 'Boogie [Woogie]', image: 'Trip/poster.jpg' });

		// Assert
		expect(await page.saved()).toBe(
			MEDIA.replace('"Old prices"', '"New prices"')
				.replace(' {height=600}', '')
				.replace(
					'{show=card  image="Trip/example.com tides.jpg" .kept}',
					'{show=card image="Trip/example.com tides.jpg" caption="Low tide, \\"springs\\" {most}" .kept}'
				)
				.replace(
					'https://youtu.be/QEcGImetsBc {show=embed}',
					'[Boogie \\[Woogie\\]](https://youtu.be/QEcGImetsBc) {show=embed image=Trip/poster.jpg}'
				)
		);
	});
});

describe('table of contents', () => {
	it('should list the page’s headings as they change and keep its fence as written', async () => {
		// Prepare
		const text =
			'---\ntitle: Garden\n---\n# Plan\n\n```kioku.contents@1\n```\n\n:::toggle Beds {heading=2}\nSoil\n:::\n';
		// The page has `title:`, so its leading heading is a block
		const page = await openEditor(text, { host, registry });
		const contents = await page.part('contents');

		// Act
		page.caret('Soil');
		page.press('Enter');
		page.type('## Paths');

		// Assert
		expect(page.kinds()).toEqual(['heading', 'contents', 'toggle']);
		expect(contents.outline.headings().map((h) => [h.level, h.text])).toEqual([
			[1, 'Plan'],
			[2, 'Beds'],
			[2, 'Paths']
		]);
		expect(await page.saved()).toBe(text.replace('Soil\n', 'Soil\n\n## Paths\n'));
	});

	it('should make an empty contents fence from the / menu', async () => {
		// Prepare
		const page = await open('Intro\n');

		// Act
		page.caret('Intro');
		page.press('Enter');
		page.type('/');
		page.pick('contents');

		// Assert
		expect(page.kinds()).toContain('contents');
		expect(await page.saved()).toContain('Intro\n\n```kioku.contents@1\n```\n');
	});
});

// Each spec's examples, which `kioku mcp`'s guide teaches, read as the spec's block and written back byte for byte
describe('the built-in blocks’ examples', () => {
	const examples = BUILT_IN_BLOCKS.flatMap((spec) =>
		spec.examples.map((example) => [spec.id, example] as const)
	);

	it('should give every built-in block a description and an example', () => {
		for (const spec of BUILT_IN_BLOCKS) {
			expect(spec.description, spec.id).toMatch(/^[A-Z].*\.$/);
			expect(spec.examples.length, spec.id).toBeGreaterThan(0);
		}
	});

	it.each(examples)(
		'should read the %s block’s example as one and write it back as it was',
		async (id, example) => {
			// Prepare
			const source = new PageSource(registry);
			const doc = source.read(await host.parse(example), example);

			// Act
			const output = await host.serialize(source.write(doc).edit, example);

			// Assert
			expect(kindsIn(doc)).toContain(id);
			expect(output.text).toBe(example);
		}
	);
});

/** The kinds of `doc`'s blocks at any depth */
function kindsIn(doc: Node): string[] {
	const kinds: string[] = [];
	doc.descendants((node) => {
		if (node.type.name === 'block') {
			kinds.push(blockAttrs(node).kind);
		}
	});
	return kinds;
}

function open(text: string): ReturnType<typeof openEditor> {
	return openEditor(text, { host, registry });
}
