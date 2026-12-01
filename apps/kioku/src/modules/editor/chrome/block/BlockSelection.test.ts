import type { Node } from 'prosemirror-model';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../../blocks';
import { PageSource } from '../../model/page-source';
import { blockRange, type TBlock } from '../../ops/blocks';
import { BlockRegistry } from '../../spec/registry';
import { crateHost } from '../../testing/crate-host';
import { stepSelection, toggleRuns } from './BlockSelection';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

describe('stepSelection function', () => {
	it('should step out of nested blocks: up to their parent, down to the block after it', async () => {
		// Prepare
		const doc = await read('- One\n  - First\n  - Last\n\nTwo\n');

		// Act
		const up = stepSelection(doc, blockRange(find(doc, 'First')), -1, false);
		const down = stepSelection(doc, blockRange(find(doc, 'Last')), 1, false);

		// Assert
		expect(up).toEqual(blockRange(find(doc, 'One')));
		expect(down).toEqual(blockRange(find(doc, 'Two')));
	});

	it("should grow to the parent's level when Shift extends past a nested group's edge", async () => {
		// Prepare
		const doc = await read('- One\n  - Nested\n\nTwo\n');

		// Act
		const grown = stepSelection(doc, blockRange(find(doc, 'Nested')), 1, true);

		// Assert
		const two = blockRange(find(doc, 'Two'));
		expect(grown).toEqual({ from: find(doc, 'One').pos, to: two.to });
	});
});

describe('toggleRuns function', () => {
	it('should add a block as a run of its own and take it out again, splitting its run', async () => {
		// Prepare
		const doc = await read('One\n\nTwo\n\nThree\n\nFour\n');
		const one = find(doc, 'One');
		const two = find(doc, 'Two');
		const three = find(doc, 'Three');
		const four = find(doc, 'Four');
		const run = { from: one.pos, to: blockRange(three).to };

		// Act
		const added = toggleRuns(doc, [run], four);
		const split = toggleRuns(doc, [run], two);

		// Assert
		expect(added).toEqual([run, blockRange(four)]);
		expect(split).toEqual([blockRange(one), blockRange(three)]);
	});

	it('should keep a block nested in a selected one selected', async () => {
		const doc = await read('- One\n  - Nested\n');
		const runs = [blockRange(find(doc, 'One'))];
		expect(toggleRuns(doc, runs, find(doc, 'Nested'))).toBeNull();
	});
});

async function read(text: string): Promise<Node> {
	return new PageSource(registry).read(await host.parse(text), text);
}

function find(doc: Node, line: string): TBlock {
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
