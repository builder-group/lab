import type { Node } from 'prosemirror-model';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../../blocks';
import { PageSource } from '../../model/page-source';
import { BlockRegistry } from '../../spec/registry';
import { crateHost } from '../../testing/crate-host';
import { LEFT, listLayout, ROW, WIDTH } from '../../testing/list-layout';
import { GUTTER_HEIGHT, GUTTER_WIDTH, gutterAt, rangeInBox, toRect } from './block-layout';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

describe('gutterAt function', () => {
	it("should center the gutter on the first line of the block at the pointer's height, left of the block", async () => {
		// Prepare
		const doc = await read('One\n\n- Two\n  - Nested\n');
		const frame = toRect(40, 10, 900, 600);

		// Act
		const gutter = gutterAt(listLayout(doc), LEFT + 300, ROW + 40, frame);

		// Assert
		expect(gutter).toEqual({
			pos: blockPos(doc, 'Nested'),
			top: 2 * ROW + ROW / 2 - GUTTER_HEIGHT / 2 - frame.top,
			left: LEFT + 24 - frame.left - GUTTER_WIDTH
		});
	});

	it('should show no gutter for a pointer far from the text', async () => {
		const doc = await read('One\n');
		const frame = toRect(0, 0, 900, 600);
		expect(gutterAt(listLayout(doc), LEFT - 200, 5, frame)).toBeNull();
		expect(gutterAt(listLayout(doc), LEFT + WIDTH + 100, 5, frame)).toBeNull();
	});
});

describe('rangeInBox function', () => {
	it('should select the blocks a rectangle touches, at the level where they are siblings', async () => {
		// Prepare
		const doc = await read('One\n\n- Two\n  - Nested\n\nThree\n');
		const box = { x0: LEFT - 50, y0: 2 * ROW + 5, x1: LEFT + 50, y1: 3 * ROW + 5 };

		// Act
		const range = rangeInBox(listLayout(doc), box);

		// Assert
		const two = blockPos(doc, 'Two');
		const three = blockPos(doc, 'Three');
		expect(range).toEqual({ from: two, to: three + (doc.nodeAt(three)?.nodeSize ?? 0) });
	});

	it('should select nothing for a rectangle beside the text', async () => {
		const doc = await read('One\n\nTwo\n');
		const box = { x0: LEFT - 90, y0: 5, x1: LEFT - 20, y1: ROW + 5 };
		expect(rangeInBox(listLayout(doc), box)).toBeNull();
	});
});

async function read(text: string): Promise<Node> {
	return new PageSource(registry).read(await host.parse(text), text);
}

function blockPos(doc: Node, line: string): number {
	let found = -1;
	doc.descendants((node, pos) => {
		if (found < 0 && node.type.name === 'block' && node.firstChild?.textContent === line) {
			found = pos;
		}
		return found < 0;
	});
	return found;
}
