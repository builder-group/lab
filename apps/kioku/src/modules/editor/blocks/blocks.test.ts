import type { Node } from '@milkdown/kit/prose/model';
import { EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { afterAll, describe, expect, it } from 'vitest';
import { PageSource } from '../model/page-source';
import { blockAttrs, markType, nodeType, schema } from '../model/schema';
import { newBlock } from '../ops/blocks';
import { BlockRegistry } from '../spec/registry';
import { fixtureHost } from '../testing/fixture-host';
import { BUILT_IN_BLOCKS } from '.';

const host = fixtureHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.flush());

const PAGE = [
	'Costs $5 and $10, where $p = 1 - q$, on @2026-12-02 in [[Garden plan#Beds|beds]].',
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
	'```kioku-view',
	'database: Notes',
	'view: Inbox',
	'```',
	'',
	'3. Third',
	'4. Fourth',
	''
].join('\n');

describe('built-in blocks', () => {
	it('should read every block by its spec and write an untouched page back as it was', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);

		// Act
		const output = await host.serialize(source.write(doc).edit, PAGE);

		// Assert
		expect(kinds(doc)).toEqual([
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
		expect(blockAt(doc, 'image').data).toMatchObject({
			src: 'Trip%20%26%20Notes/photo%201.png',
			alt: 'photo',
			title: 'At dawn'
		});
		expect(blockAt(doc, 'numbered').data['number']).toBe(3);
		expect(inlineNames(doc)).toEqual(['math_inline', 'date', 'wiki_link']);
		expect(output.text).toBe(PAGE);
	});

	it('should write changed inline atoms and colour spans, keeping the rest of their line', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);
		const edited = edit(doc, (tr) => {
			tr.doc.descendants((node, pos) => {
				if (node.type.name === 'date') {
					tr.setNodeMarkup(pos, undefined, { ...node.attrs, value: '2026-12-03' });
				}
				if (node.type.name === 'math_inline') {
					tr.setNodeMarkup(pos, undefined, { ...node.attrs, text: 'p = q' });
				}
			});
			const at = textPos(tr.doc, 'daily');
			tr.addMark(at, at + 'daily'.length, markType('color').create({ background: 'yellow' }));
		});

		// Act
		const output = await host.serialize(source.write(edited).edit, PAGE);

		// Assert
		expect(output.text).toBe(
			PAGE.replace('$p = 1 - q$', '$p = q$')
				.replace('@2026-12-02', '@2026-12-03')
				.replace('==daily==', '[==daily==]{background=yellow}')
		);
	});

	it('should write a new page link, date and equation typed into a line', async () => {
		// Prepare
		const page = 'See\n';
		const { source, doc } = await open(page);
		const edited = edit(doc, (tr) => {
			const end = textPos(tr.doc, 'See') + 3;
			tr.insert(end, [
				schema.text(' '),
				nodeType('wiki_link').create({ target: 'Welcome' }),
				schema.text(' on '),
				nodeType('date').create({ value: '2026-12-09' }),
				schema.text(' or '),
				nodeType('math_inline').create({ text: 'x^2' }),
				schema.text(' and '),
				schema.text('red', [markType('color').create({ color: 'red' })])
			]);
		});

		// Act
		const output = await host.serialize(source.write(edited).edit, page);

		// Assert
		expect(output.text).toBe('See [[Welcome]] on @2026-12-09 or $x^2$ and [red]{color=red}\n');
	});

	it('should write source changes to code, math and a database view’s settings', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);
		const edited = edit(doc, (tr) => {
			appendCode(tr, 'math', ' + 1');
			const view = find(tr.doc, 'view');
			tr.setNodeMarkup(view.pos + 1, undefined, { text: 'database: Notes\n' });
			const image = find(tr.doc, 'image');
			tr.setNodeMarkup(image.pos, undefined, {
				...blockAttrs(image.node),
				data: { ...blockAttrs(image.node).data, src: 'b.png' }
			});
		});

		// Act
		const output = await host.serialize(source.write(edited).edit, PAGE);

		// Assert
		expect(output.text).toBe(
			PAGE.replace('E = mc^2', 'E = mc^2 + 1')
				.replace('Trip%20%26%20Notes/photo%201.png', 'b.png')
				.replace('database: Notes\nview: Inbox\n', 'database: Notes\n')
		);
	});

	it('should read an image’s width from its attributes and write a new one after the image', async () => {
		// Prepare
		const page = 'Intro\n\n![Beds](Garden/beds.png) {width=320}\n';
		const { source, doc } = await open(page);
		const untouched = await host.serialize(source.write(doc).edit, page);
		const edited = edit(doc, (tr) => {
			const image = find(tr.doc, 'image');
			tr.setNodeMarkup(image.pos, undefined, {
				...blockAttrs(image.node),
				data: { ...blockAttrs(image.node).data, width: 480 }
			});
		});

		// Act
		const output = await host.serialize(source.write(edited).edit, page);

		// Assert
		expect(blockAt(doc, 'image').data['width']).toBe(320);
		expect(untouched.text).toBe(page);
		expect(output.text).toBe(page.replace('{width=320}', '{width=480}'));
	});

	it('should write a code block turned into Mermaid by its language as a mermaid fence', async () => {
		// Prepare
		const page = '```\ngraph LR\n  A --> B\n```\n';
		const { source, doc } = await open(page);
		const edited = edit(doc, (tr) => {
			const code = find(tr.doc, 'code');
			const kind = registry.codeSpec('mermaid')?.id;
			tr.setNodeMarkup(code.pos, undefined, {
				...blockAttrs(code.node),
				kind,
				data: { info: 'mermaid' }
			});
		});

		// Act
		const output = await host.serialize(source.write(edited).edit, page);

		// Assert
		expect(kind(edited)).toBe('mermaid');
		expect(output.text).toBe('```mermaid\ngraph LR\n  A --> B\n```\n');
	});

	it('should write new blocks the / menu makes in their Markdown forms', async () => {
		// Prepare
		const page = 'Intro\n';
		const { source, doc } = await open(page);
		const made = ['math', 'table', 'view', 'image'].map((id) => {
			const spec = registry.require(id);
			return id === 'view'
				? nodeType('block').create(
						{ kind: 'view', data: {} },
						nodeType('atom').create({ text: 'database: Notes\n' })
					)
				: id === 'image'
					? newBlock(spec, { src: 'a.png', alt: 'A' })
					: newBlock(spec);
		});
		const edited = edit(doc, (tr) => tr.insert(tr.doc.content.size, made));

		// Act
		const output = await host.serialize(source.write(edited).edit, page);

		// Assert
		expect(output.text).toBe(
			[
				'Intro',
				'',
				'$$',
				'$$',
				'',
				'|     |     |     |',
				'| --- | --- | --- |',
				'|     |     |     |',
				'|     |     |     |',
				'',
				'```kioku-view',
				'database: Notes',
				'```',
				'',
				'![A](a.png)',
				''
			].join('\n')
		);
	});
});

async function open(text: string): Promise<{ source: PageSource; doc: Node }> {
	const source = new PageSource(registry);
	const doc = source.read(await host.parse(text), text);
	return { source, doc };
}

function edit(doc: Node, change: (tr: Transaction) => void): Node {
	const state = EditorState.create({ doc });
	const tr = state.tr;
	change(tr);
	return state.apply(tr).doc;
}

function kinds(doc: Node): string[] {
	const out: string[] = [];
	doc.forEach((node) => out.push(blockAttrs(node).kind));
	return out;
}

function kind(doc: Node): string {
	return blockAttrs(doc.child(0)).kind;
}

function find(doc: Node, kindName: string): { pos: number; node: Node } {
	let found: { pos: number; node: Node } | null = null;
	doc.descendants((node, pos) => {
		if (found == null && node.type.name === 'block' && blockAttrs(node).kind === kindName) {
			found = { pos, node };
		}
		return found == null;
	});
	if (found == null) {
		throw new Error(`No ${kindName} block`);
	}
	return found;
}

function blockAt(doc: Node, kindName: string): ReturnType<typeof blockAttrs> {
	return blockAttrs(find(doc, kindName).node);
}

function inlineNames(doc: Node): string[] {
	const out: string[] = [];
	doc.descendants((node) => {
		if (['wiki_link', 'date', 'math_inline'].includes(node.type.name)) {
			out.push(node.type.name);
		}
	});
	return out;
}

/** Types `text` at the end of a block's code */
function appendCode(tr: Transaction, kindName: string, text: string): void {
	const block = find(tr.doc, kindName);
	const code = block.node.firstChild;
	if (code == null) {
		throw new Error(`No code in ${kindName}`);
	}
	tr.insertText(text, block.pos + 1 + code.nodeSize - 1);
}

/** The position of the first text reading `text` */
function textPos(doc: Node, text: string): number {
	let at: number | null = null;
	doc.descendants((node, pos) => {
		if (at == null && node.isText && node.text?.includes(text) === true) {
			at = pos + (node.text.indexOf(text) ?? 0);
		}
		return at == null;
	});
	if (at == null) {
		throw new Error(`No text "${text}"`);
	}
	return at;
}
