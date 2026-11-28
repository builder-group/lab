import type { Node } from '@milkdown/kit/prose/model';
import { EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { Mapping } from '@milkdown/kit/prose/transform';
import { afterAll, describe, expect, it } from 'vitest';
import { BASIC_BLOCKS } from '../blocks/basic';
import { PageSource } from '../model/page-source';
import { BlockRegistry } from '../spec/registry';
import { fixtureHost } from '../testing/fixture-host';
import {
	blockRange,
	duplicateRange,
	indent,
	moveRange,
	outdent,
	shiftRange,
	turnInto,
	type TBlock
} from './blocks';

const host = fixtureHost();
const registry = new BlockRegistry(BASIC_BLOCKS);

afterAll(() => host.flush());

describe('block operations', () => {
	it('should nest a text line under the list item above on Tab', async () => {
		const page = await open('- One\n\nPara\n');
		const text = await page.run((tr) => indent(tr, blockRange(page.find('Para')), registry));
		expect(text).toBe('- One\n\n  Para\n');
	});

	it('should refuse to nest a text line under a text line', async () => {
		const page = await open('One\n\nTwo\n');
		const tr = page.state.tr;
		expect(indent(tr, blockRange(page.find('Two')), registry)).toBeNull();
		expect(tr.docChanged).toBe(false);
	});

	it('should nest into a toggle and lift back out after it', async () => {
		// Prepare
		const page = await open(':::toggle Tog\nChild\n:::\n\nAfter\n');

		// Act
		const nested = await page.run((tr) => indent(tr, blockRange(page.find('After')), registry));
		const lifted = await page.run((tr) => outdent(tr, blockRange(page.find('After'))));

		// Assert
		expect(nested).toBe(':::toggle Tog\nChild\n\nAfter\n:::\n');
		expect(lifted).toBe(':::toggle Tog\nChild\n:::\n\nAfter\n');
	});

	it('should move a block down with its nested blocks, keeping their bytes', async () => {
		const page = await open('* One\n    * Nested\n\nTwo\n');
		const text = await page.run((tr) => shiftRange(tr, blockRange(page.find('One')), 1));
		expect(text).toBe('Two\n\n* One\n    * Nested\n');
	});

	it('should duplicate a block right after it', async () => {
		const page = await open('One\n\nTwo\n');
		const text = await page.run((tr) => duplicateRange(tr, blockRange(page.find('One'))));
		expect(text).toBe('One\n\nOne\n\nTwo\n');
	});

	it('should drop a block into an empty toggle, making its group', async () => {
		const page = await open(':::toggle Empty\n:::\n\nMove me\n');
		const toggle = page.find('Empty');
		const text = await page.run((tr) =>
			moveRange(tr, blockRange(page.find('Move me')), { into: toggle.pos, isFirst: true })
		);
		expect(text).toBe(':::toggle Empty\nMove me\n:::\n');
	});

	it('should turn a toggle into text and put its blocks after it', async () => {
		const page = await open(':::toggle Tog\nChild\n:::\n');
		const text = await page.run((tr) =>
			turnInto(tr, page.find('Tog').pos, registry.require('text'), {}, registry)
		);
		expect(text).toBe('Tog\n\nChild\n');
	});

	it('should keep a to-do’s line when it turns into a bulleted item', async () => {
		const page = await open('- [ ] Task with _style_\n');
		const text = await page.run((tr) =>
			turnInto(tr, page.find('Task with style').pos, registry.require('bullet'), {}, registry)
		);
		expect(text).toBe('- Task with _style_\n');
	});
});

interface TPage {
	state: EditorState;
	find: (line: string) => TBlock;
	/** Applies an operation and saves, resolving to the page's new text */
	run: (op: (tr: Transaction) => unknown) => Promise<string>;
}

async function open(text: string): Promise<TPage> {
	const source = new PageSource(registry);
	const doc = source.read(await host.parse(text), text);
	const page: TPage = {
		state: EditorState.create({ doc }),
		find: (line) => findBlock(page.state.doc, line),
		run: async (op) => {
			const tr = page.state.tr;
			op(tr);
			page.state = page.state.apply(tr);
			const save = source.write(page.state.doc);
			const output = await host.serialize(save.edit, save.original);
			const placed = page.state.tr;
			const unchanged = source.place(placed, save, output, new Mapping());
			page.state = page.state.apply(placed);
			source.settle(page.state.doc, unchanged);
			return output.text;
		}
	};
	return page;
}

function findBlock(doc: Node, line: string): TBlock {
	let found: TBlock | null = null;
	doc.descendants((node, pos) => {
		if (found == null && node.type.name === 'block' && node.firstChild?.textContent === line) {
			found = { pos, node };
		}
		return found == null;
	});
	if (found == null) {
		throw new Error(`No block "${line}"`);
	}
	return found;
}
