import { ChartBar, Square } from 'lucide-react';
import type { Node } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '.';
import { PageSource } from '../model/page-source';
import { blockAttrs } from '../model/schema';
import { lineEnd, newBlock } from '../ops/blocks';
import { BlockRegistry } from '../spec/registry';
import { defineBlock, type TBlockDefinition } from '../spec/types';
import { fixtureHost } from '../testing/fixture-host';

// Blocks no built-in is, declared as a workspace's would be: a directive holding blocks and a fence of settings
const box = defineBlock({
	id: 'box',
	label: 'Box',
	icon: Square,
	markdown: { directive: 'box' },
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
	icon: ChartBar,
	markdown: { fence: 'chart' },
	content: 'none',
	slash: [{ id: 'chart', label: 'Chart' }]
});

const host = fixtureHost();
const registry = new BlockRegistry([...BUILT_IN_BLOCKS, box, chart]);

afterAll(() => host.flush());

const PAGE = [
	'Intro',
	'',
	':::box Plan {tone=warm}',
	'Inside',
	':::',
	'',
	'```kioku-chart',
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
		expect(kinds(doc)).toEqual(['text', 'box', 'chart', 'source']);
		expect(blockAttrs(find(doc, 'box').node).data['tone']).toBe('warm');
		expect(output.text).toBe(PAGE);
	});

	it('should write an edit to a directive’s title and a fence’s settings, keeping the unknown directive', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);
		const edited = edit(doc, (tr) => {
			tr.insertText(' today', lineEnd(find(tr.doc, 'box')) ?? 0);
			tr.setNodeMarkup(find(tr.doc, 'chart').pos + 1, undefined, { text: 'type: line\n' });
		});

		// Act
		const output = await host.serialize(source.write(edited).edit, PAGE);

		// Assert
		expect(output.text).toBe(
			PAGE.replace('Plan {', 'Plan today {').replace('type: bar', 'type: line')
		);
	});

	it('should write a directive and a fence the / menu makes in their Markdown forms', async () => {
		// Prepare
		const page = 'Intro\n';
		const { source, doc } = await open(page);
		const made = ['box-warm', 'chart'].map((id) => {
			const found = registry.slash(id);
			if (found == null) {
				throw new Error(`No / menu entry ${id}`);
			}
			return newBlock(found.spec, found.attrs);
		});
		const edited = edit(doc, (tr) => tr.insert(tr.doc.content.size, made));

		// Act
		const output = await host.serialize(source.write(edited).edit, page);

		// Assert
		expect(kinds(edited)).toEqual(['text', 'box', 'chart']);
		expect(output.text).toBe('Intro\n\n:::box{tone=warm}\n:::\n\n```kioku-chart\n```\n');
	});

	it('should refuse a spec whose Markdown form can’t save what it declares', () => {
		const spec = (change: Partial<TBlockDefinition>): TBlockDefinition => ({
			...chart,
			...change
		});

		// A directive saved without its line, a fence's settings as code, attributes and colours with no `{…}`
		expect(() => defineBlock(spec({ markdown: { directive: 'kanban' } }))).toThrow(
			'a directive holds line and blocks, not none'
		);
		expect(() => defineBlock(spec({ content: { code: true } }))).toThrow(
			'a fence holds none, not code'
		);
		expect(() => defineBlock(spec({ attrs: { theme: { type: 'string' } } }))).toThrow(
			'theme would never be written'
		);
		expect(() =>
			defineBlock(spec({ markdown: { code: 'chart' }, content: { code: true }, colors: true }))
		).toThrow('color, background would never be written');
	});

	it('should refuse two blocks with one id, Markdown form or / menu id', () => {
		expect(() => new BlockRegistry([...BUILT_IN_BLOCKS, box, { ...box, id: 'box-2' }])).toThrow(
			'claims the Markdown form :::box'
		);
		expect(
			() => new BlockRegistry([box, { ...chart, slash: [{ id: 'box', label: 'B' }] }])
		).toThrow('/ menu id "box"');
		expect(() => new BlockRegistry([chart, { ...box, id: 'chart' }])).toThrow(
			'Two blocks have the id "chart"'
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
