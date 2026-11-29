import type { Node } from '@milkdown/kit/prose/model';
import { EditorState } from '@milkdown/kit/prose/state';
import { Mapping } from '@milkdown/kit/prose/transform';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { isKeep, type TEditBlock } from '../markdown/ast';
import { BlockRegistry } from '../spec/registry';
import { fixtureHost } from '../testing/fixture-host';
import { PageSource } from './page-source';

const host = fixtureHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.flush());

const PAGE = [
	'# Plans',
	'',
	'- **Packing** list {color=blue}',
	'  - Tent',
	'    * Pegs and _lines_',
	'  - Stove',
	'',
	':::toggle Day 1: Arrival {level=2}',
	'Check in',
	':::',
	'',
	'> [!tip] Remember',
	'> Water',
	'',
	'| a | b |',
	'| - | - |',
	'| 1 | 2 |',
	''
].join('\n');

describe('PageSource class', () => {
	it('should send an untouched page as the spans of its top-level blocks', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);

		// Act
		const save = source.write(doc);

		// Assert
		expect(save.edit.blocks.every(isKeep)).toBe(true);
		expect(save.edit.blocks).toHaveLength(5);
		const output = await host.serialize(save.edit, PAGE);
		expect(output.text).toBe(PAGE);
	});

	it('should send one edited line as the one written node on its path', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);
		const edited = typeAtEnd(doc, 'Pegs and lines', '!');

		// Act
		const save = source.write(edited);
		const output = await host.serialize(save.edit, PAGE);

		// Assert
		expect(writtenPaths(save.edit.blocks)).toEqual([[1, 1, 1, 0]]);
		expect(output.text).toBe(PAGE.replace('_lines_', '_lines!_'));
		expect(output.changes).toHaveLength(1);
	});

	it('should save again from the answer’s spans, without reading the page again', async () => {
		// Prepare
		const { source, doc } = await open(PAGE);
		const first = typeAtEnd(doc, 'Tent', ' (big)');
		const firstSave = source.write(first);
		const firstOutput = await host.serialize(firstSave.edit, PAGE);
		let state = EditorState.create({ doc: first });
		const tr = state.tr;
		const unchanged = source.place(tr, firstSave, firstOutput, new Mapping());
		state = state.apply(tr);
		source.settle(state.doc, unchanged);

		// Act
		const second = typeAtEnd(state.doc, 'Check in', ' at 3');
		const secondSave = source.write(second);
		const output = await host.serialize(secondSave.edit, firstOutput.text);

		// Assert
		expect(source.text).toBe(firstOutput.text);
		expect(writtenPaths(secondSave.edit.blocks)).toEqual([[2, 0]]);
		expect(output.text).toBe(
			PAGE.replace('Tent', 'Tent (big)').replace('Check in', 'Check in at 3')
		);
	});

	it('should keep a toggle title’s pieces after a save that wrote the toggle', async () => {
		// Prepare
		const page = ':::toggle Plans with _style_\nOne\n:::\n';
		const { source, doc } = await open(page);
		const first = typeAtEnd(doc, 'One', '!');
		const firstSave = source.write(first);
		const firstOutput = await host.serialize(firstSave.edit, page);
		let state = EditorState.create({ doc: first });
		const tr = state.tr;
		source.settle(tr.doc, source.place(tr, firstSave, firstOutput, new Mapping()));
		state = state.apply(tr);
		source.settle(state.doc, []);

		// Act
		const second = typeAtEnd(state.doc, 'One!', '?');
		const output = await host.serialize(source.write(second).edit, firstOutput.text);

		// Assert
		expect(firstOutput.text).toBe(':::toggle Plans with _style_\nOne!\n:::\n');
		expect(output.text).toBe(':::toggle Plans with _style_\nOne!?\n:::\n');
	});
});

async function open(text: string): Promise<{ source: PageSource; doc: Node }> {
	const source = new PageSource(registry);
	const doc = source.read(await host.parse(text), text);
	return { source, doc };
}

/** The document with `text` typed at the end of the first line reading `line` */
function typeAtEnd(doc: Node, line: string, text: string): Node {
	let at: number | null = null;
	doc.descendants((node, pos) => {
		if (at == null && node.type.name === 'line' && node.textContent === line) {
			at = pos + 1 + node.content.size;
		}
		return at == null;
	});
	if (at == null) {
		throw new Error(`No line "${line}"`);
	}
	const state = EditorState.create({ doc });
	return state.apply(state.tr.insertText(text, at)).doc;
}

/** The index paths of written nodes whose children are all kept, the edit's leaves */
function writtenPaths(blocks: readonly TEditBlock[], path: number[] = []): number[][] {
	return blocks.flatMap((block, index) => {
		if (isKeep(block)) {
			return [];
		}
		const children = 'children' in block ? block.children : [];
		const below = writtenPaths(children, [...path, index]);
		return below.length > 0 ? below : [[...path, index]];
	});
}
