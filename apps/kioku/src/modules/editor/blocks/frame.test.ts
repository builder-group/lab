// @vitest-environment happy-dom
import type { Node } from 'prosemirror-model';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '.';
import { PageSource } from '../model/page-source';
import { blockAttrs } from '../model/schema';
import { BlockRegistry } from '../spec/registry';
import { defineBlock, type TBlockDefinition } from '../spec/types';
import { crateHost } from '../testing/crate-host';
import { openEditor } from '../testing/test-editor';

// Blocks beside the built-in ones: a third party's directive holding blocks and a fence of settings
const box = defineBlock({
	id: 'box',
	label: 'Box',
	description: 'A box of blocks with a tone.',
	examples: [':::acme.box Plan {tone=warm}\n\nInside\n\n:::\n'],
	icon: 'square-dashed',
	markdown: { directive: 'box', owner: 'acme' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { tone: { type: 'string', default: 'plain' } },
	slash: [
		{ id: 'box', label: 'Box' },
		{ id: 'box-warm', label: 'Warm box', attrs: { tone: 'warm' } }
	]
});
const chart = defineBlock({
	id: 'chart',
	label: 'Chart',
	description: 'A chart drawn from its settings.',
	examples: ['```kioku.chart@1\ntype: bar\n```\n'],
	icon: 'workflow',
	markdown: { fence: 'chart', version: 1 },
	content: 'none',
	slash: [{ id: 'chart', label: 'Chart' }],
	// A part that edits its settings, which the tests drive as it would
	view: { preview: () => null }
});

const host = crateHost();
const registry = new BlockRegistry([...BUILT_IN_BLOCKS, box, chart]);

afterAll(() => host.close());

const PAGE = [
	'Intro',
	'',
	':::acme.box Plan {tone=warm}',
	'Inside',
	':::',
	'',
	'```kioku.chart',
	'type: bar',
	'```',
	'',
	':::unknown',
	'Kept',
	':::',
	''
].join('\n');

describe('blocks declared beside the built-in ones', () => {
	it('should read a directive and a fence by their specs and write them untouched as they were', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);

		// Act
		const output = await host.serialize(source.write(doc).edit, PAGE);

		// Assert
		expect(kinds(doc)).toEqual(['text', 'box', 'chart', 'frame']);
		expect(blockAttrs(find(doc, 'box').node).data['tone']).toBe('warm');
		expect(output.text).toBe(PAGE);
	});

	it('should write an edit to a directive’s title and a fence’s data, keeping the unknown directive', async () => {
		// Prepare
		const page = await openEditor(PAGE, { host, registry });

		// Act
		page.caret('Plan');
		page.type(' today');
		(await page.part('chart')).setSource('type: line\n');

		// Assert
		expect(await page.saved()).toBe(
			PAGE.replace('Plan {', 'Plan today {').replace('type: bar', 'type: line')
		);
	});

	it('should write a directive and a fence the / menu makes in their Markdown forms', async () => {
		// Prepare
		const page = await openEditor('Intro\n', { host, registry });

		// Act
		page.caret('Intro');
		page.press('Enter');
		page.type('/');
		page.pick('chart');
		page.type('/');
		page.pick('box-warm');

		// Assert
		expect(page.kinds()).toEqual(['text', 'chart', 'box']);
		expect(await page.saved()).toBe(
			'Intro\n\n```kioku.chart@1\n```\n\n:::acme.box@1 {tone=warm}\n:::\n'
		);
	});

	it('should refuse a spec whose Markdown form can’t save what it declares', () => {
		const spec = (change: Partial<TBlockDefinition>): TBlockDefinition => ({
			...chart,
			...change
		});

		// A directive saved without its line, a fence's settings as code, attributes and colors with no `{…}`, as an equation
		expect(() => defineBlock(spec({ markdown: { directive: 'kanban' } }))).toThrow(
			'a directive holds line and blocks, not none'
		);
		expect(() => defineBlock(spec({ content: { code: true } }))).toThrow(
			'a fence holds none, not code'
		);
		expect(() =>
			defineBlock(
				spec({
					markdown: { native: 'math' },
					content: { code: true },
					attrs: { theme: { type: 'string' } }
				})
			)
		).toThrow('theme would never be written');
		expect(() =>
			defineBlock(spec({ markdown: { native: 'math' }, content: { code: true }, colors: true }))
		).toThrow('color, background would never be written');
	});

	it('should refuse two blocks with one id, Markdown form or / menu id', () => {
		expect(() => new BlockRegistry([...BUILT_IN_BLOCKS, box, { ...box, id: 'box-2' }])).toThrow(
			'claims the Markdown form :::acme.box'
		);
		expect(
			() => new BlockRegistry([box, { ...chart, slash: [{ id: 'box', label: 'B' }] }])
		).toThrow('/ menu id "box"');
		expect(() => new BlockRegistry([chart, { ...box, id: 'chart' }])).toThrow(
			'Two blocks have the id "chart"'
		);
	});
});

// A third party's blocks, `<owner>.<name>`, as a device without them reads them
const PARTY = [
	'Intro',
	'',
	':::acme.quiz Capitals {acme.shuffle=true}',
	'Which is the capital of **France**?',
	'',
	'- Paris',
	'- Lyon',
	':::',
	'',
	'```acme.map',
	'place: Lisbon',
	'```',
	''
].join('\n');

describe('blocks from a third party this device doesn’t have', () => {
	it('should show a container as a frame of its blocks and a fence as code, and write both as they were', async () => {
		// Prepare
		const { source, doc } = await open(PARTY);

		// Act
		const output = await host.serialize(source.write(doc).edit, PARTY);

		// Assert
		expect(kinds(doc)).toEqual(['text', 'frame', 'code']);
		expect(blockAttrs(find(doc, 'frame').node).form['name']).toBe('acme.quiz');
		expect(output.text).toBe(PARTY);
	});

	it('should write an edit to a fence as to code, with its name kept', async () => {
		// Prepare
		const page = await openEditor(PARTY, { host, registry });

		// Act
		page.caret('Lisbon');
		page.type(' and Porto');

		// Assert
		expect(await page.saved()).toBe(PARTY.replace('Lisbon', 'Lisbon and Porto'));
	});

	it('should write an edit to a frame’s title and blocks with its identity and attributes kept', async () => {
		// Prepare
		const page = await openEditor(PARTY, { host, registry });

		// Act
		page.caret('Capitals');
		page.type(' of Europe');
		page.caret('Lyon');
		page.type(' and Nice');

		// Assert
		expect(await page.saved()).toBe(
			PARTY.replace('Capitals {', 'Capitals of Europe {').replace('- Lyon', '- Lyon and Nice')
		);
	});
});

// Blocks a newer version wrote than the specs here know, Kioku's and a third party's alike
const NEWER = [
	'Intro',
	'',
	':::acme.box@2 Plan {tone=warm}',
	'Inside',
	':::',
	'',
	'```kioku.chart@2',
	'type: bar',
	'```',
	'',
	'```kioku.someday',
	'database: Notes',
	'```',
	''
].join('\n');

describe('blocks in a version newer than their spec knows', () => {
	it('should leave them unclaimed, a container a frame and a fence its source, and write them as they were', async () => {
		// Prepare
		const { source, doc } = await open(NEWER);

		// Act
		const output = await host.serialize(source.write(doc).edit, NEWER);

		// Assert
		expect(kinds(doc)).toEqual(['text', 'frame', 'source', 'source']);
		expect(blockAttrs(find(doc, 'frame').node).form['name']).toBe('acme.box@2');
		expect(output.text).toBe(NEWER);
	});

	it('should keep them byte for byte when the page around them changes', async () => {
		// Prepare
		const page = await openEditor(NEWER, { host, registry });

		// Act
		page.caret('Intro');
		page.type(' today');
		page.caret('Inside');
		page.type(' too');

		// Assert
		expect(await page.saved()).toBe(
			NEWER.replace('Intro', 'Intro today').replace('Inside', 'Inside too')
		);
	});

	it('should claim a version up to the one it knows and write it back in the version it was read with', async () => {
		// Prepare
		const newer = new BlockRegistry([
			...BUILT_IN_BLOCKS,
			{ ...box, markdown: { directive: 'box', owner: 'acme', version: 2 } },
			chart
		]);
		const page = await openEditor(PAGE, { host, registry: newer });

		// Act
		page.caret('Plan');
		page.type(' today');
		(await page.part('chart')).setSource('type: line\n');

		// Assert
		expect(page.kinds()).toEqual(['text', 'box', 'chart', 'frame']);
		expect(await page.saved()).toBe(
			PAGE.replace('Plan {', 'Plan today {').replace('type: bar', 'type: line')
		);
	});

	it('should refuse a third party’s block without an identity’s form and a Kioku one naming a version', () => {
		expect(() => defineBlock({ ...box, markdown: { directive: 'my box', owner: 'acme' } })).toThrow(
			"acme.my box@1 isn't an identity"
		);
		expect(() => defineBlock({ ...box, markdown: { directive: 'box', version: 2 } })).toThrow(
			"Kioku's own blocks have the workspace's version"
		);
	});
});

// Containers no block declares, in the places and forms section 9.3 of the body spec allows
describe('a container no block declares', () => {
	it.each([
		['inside another', '::::outer Plans\n\n:::inner\n\nKept\n\n:::\n\n::::\n'],
		['inside a toggle', '::::toggle Plans\n\n:::unknown\n\nKept\n\n:::\n\n::::\n'],
		[
			'inside a column',
			':::::columns\n\n::::column\n\n:::unknown\n\nKept\n\n:::\n\n::::\n\n::::column\n\nBeside\n\n::::\n\n:::::\n'
		],
		['in a list item', '- Item\n\n  :::unknown\n\n  Kept\n\n  :::\n'],
		['in a quote', '> :::unknown\n>\n> Kept\n>\n> :::\n'],
		['unclosed', 'Intro\n\n:::unknown\n\nKept\n'],
		['with more colons than it needs', ':::::unknown\n\nKept\n\n:::::\n'],
		['named in another case than a block', ':::Toggle Plans\n\nKept\n\n:::\n'],
		['named without an identity’s form', ':::toggle_x Plans\n\nKept\n\n:::\n'],
		[
			'with a class, an id, a key and an anchor',
			':::unknown Plans {.wide #plans tone=warm} ^plans\n\nKept\n\n:::\n'
		],
		['without blank lines inside', ':::unknown\nKept\n:::\n']
	])('should read one %s as a frame and write it as it was', async (_, text) => {
		// Prepare
		const { source, doc } = await open(text);

		// Act
		const output = await host.serialize(source.write(doc).edit, text);

		// Assert
		expect(framesIn(doc)).toBeGreaterThan(0);
		expect(output.text).toBe(text);
	});

	it.each([
		['inside another', '::::outer Plans\n\n:::inner\n\nKept\n\n:::\n\n::::\n'],
		['in a list item', '- Item\n\n  :::unknown\n\n  Kept\n\n  :::\n'],
		['in a quote', '> :::unknown\n>\n> Kept\n>\n> :::\n'],
		['with more colons than it needs', ':::::unknown\n\nKept\n\n:::::\n'],
		['named without an identity’s form', ':::toggle_x Plans\n\nKept\n\n:::\n'],
		[
			'with a class, an id, a key and an anchor',
			':::unknown Plans {.wide #plans tone=warm} ^plans\n\nKept\n\n:::\n'
		],
		['without blank lines inside', ':::unknown\nKept\n:::\n']
	])('should write an edit inside one %s with its lines around kept', async (_, text) => {
		// Prepare
		const page = await openEditor(text, { host, registry });

		// Act
		page.caret('Kept');
		page.type(' safe');

		// Assert
		expect(await page.saved()).toBe(text.replace('Kept', 'Kept safe'));
	});
});

/** How many frames `doc` holds, at any depth */
function framesIn(doc: Node): number {
	let count = 0;
	doc.descendants((node) => {
		if (blockAttrs(node).kind === 'frame') {
			count += 1;
		}
	});
	return count;
}

async function open(text: string): Promise<{ source: PageSource; doc: Node }> {
	const source = new PageSource(registry);
	const doc = source.read(await host.parse(text), text);
	return { source, doc };
}

function kinds(doc: Node): string[] {
	const out: string[] = [];
	doc.forEach((node) => out.push(blockAttrs(node).kind));
	return out;
}

function find(doc: Node, kind: string): { pos: number; node: Node } {
	let found: { pos: number; node: Node } | null = null;
	doc.forEach((node, pos) => {
		if (found == null && blockAttrs(node).kind === kind) {
			found = { pos, node };
		}
	});
	if (found == null) {
		throw new Error(`No ${kind} block`);
	}
	return found;
}
