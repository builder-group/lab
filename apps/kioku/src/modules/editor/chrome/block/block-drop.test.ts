import type { Node } from 'prosemirror-model';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../../blocks';
import { PageSource } from '../../model/page-source';
import { blockRange, groupOf, type TBlock } from '../../ops/blocks';
import { BlockRegistry } from '../../spec/registry';
import { crateHost } from '../../testing/crate-host';
import { LEFT, listLayout, ROW, WIDTH } from '../../testing/list-layout';
import { besideAt, dropAt, NO_RANGE } from './block-drop';
import { toRect } from './block-layout';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);
const frame = toRect(40, 10, 900, 600);

afterAll(() => host.close());

describe('dropAt function', () => {
	it('should drop before a block in the upper half of its line and after it in the lower half', async () => {
		// Prepare
		const doc = await read('One\n\nTwo\n\nThree\n');
		const layout = listLayout(doc);
		const two = find(doc, 'Two');
		const dragged = blockRange(find(doc, 'Three'));

		// Act
		const above = dropAt(layout, registry, dragged, LEFT + 10, ROW + 5, frame);
		const below = dropAt(layout, registry, dragged, LEFT + 10, ROW + 25, frame);

		// Assert
		expect(above?.target).toEqual({ before: two.pos });
		expect(above?.line).toEqual({
			top: ROW - frame.top - 2,
			left: LEFT - frame.left,
			width: WIDTH
		});
		expect(below?.target).toEqual({ after: two.pos + two.node.nodeSize });
	});

	it('should not drop blocks onto themselves', async () => {
		const doc = await read('One\n\nTwo\n');
		const dragged = blockRange(find(doc, 'Two'));
		expect(dropAt(listLayout(doc), registry, dragged, LEFT + 10, ROW + 5, frame)).toBeNull();
	});

	it('should drop as the first nested block below a block whose nested blocks show', async () => {
		// Prepare
		const doc = await read('- One\n  - Nested\n- Two\n');
		const one = find(doc, 'One');
		const group = groupOf(one);

		// Act
		const drop = dropAt(listLayout(doc), registry, NO_RANGE, LEFT + 10, 25, frame);

		// Assert
		expect(drop?.target).toEqual({ before: (group?.pos ?? -1) + 1 });
	});

	it('should drop into a block that holds blocks when the pointer is right of its text', async () => {
		// Prepare
		const doc = await read('- One\n\nTwo\n');
		const one = find(doc, 'One');

		// Act
		const right = dropAt(listLayout(doc), registry, NO_RANGE, LEFT + 60, 25, frame);
		const left = dropAt(listLayout(doc), registry, NO_RANGE, LEFT + 10, 25, frame);

		// Assert
		expect(right?.target).toEqual({ into: one.pos, isFirst: false });
		expect(left?.target).toEqual({ after: one.pos + one.node.nodeSize });
	});

	it("should drop after a last nested block's parent when the pointer is left of the nested block", async () => {
		// Prepare
		const doc = await read('- One\n  - Nested\n\nTwo\n');
		const one = find(doc, 'One');
		const nested = find(doc, 'Nested');

		// Act
		const inside = dropAt(listLayout(doc), registry, NO_RANGE, LEFT + 30, ROW + 25, frame);
		const outside = dropAt(listLayout(doc), registry, NO_RANGE, LEFT + 2, ROW + 25, frame);

		// Assert
		expect(inside?.target).toEqual({ after: nested.pos + nested.node.nodeSize });
		expect(outside?.target).toEqual({ after: one.pos + one.node.nodeSize });
	});
});

describe('besideAt function', () => {
	it("should drop into a column right of a block on its right edge, as a line the block's height", async () => {
		// Prepare
		const doc = await read('One\n\nTwo\n');
		const two = find(doc, 'Two');
		const right = LEFT + WIDTH;

		// Act
		const drop = besideAt(listLayout(doc), registry, NO_RANGE, right - 10, ROW + 5, frame, false);

		// Assert
		expect(drop?.target).toEqual({ beside: two.pos, side: 'right' });
		expect(drop?.line).toEqual({
			top: ROW - frame.top,
			left: right + 4 - frame.left,
			width: 3,
			height: ROW
		});
	});

	it('should drop left of a block only once the pointer came there from aside', async () => {
		// Prepare
		const doc = await read('One\n\nTwo\n');
		const two = find(doc, 'Two');
		const layout = listLayout(doc);

		// Act
		const fromHandle = besideAt(layout, registry, NO_RANGE, LEFT - 20, ROW + 5, frame, false);
		const fromAside = besideAt(layout, registry, NO_RANGE, LEFT - 20, ROW + 5, frame, true);

		// Assert
		expect(fromHandle).toBeNull();
		expect(fromAside?.target).toEqual({ beside: two.pos, side: 'left' });
	});

	it('should not put blocks in a column beside themselves', async () => {
		const doc = await read('One\n\nTwo\n');
		const dragged = blockRange(find(doc, 'Two'));
		const x = LEFT + WIDTH - 10;
		expect(besideAt(listLayout(doc), registry, dragged, x, ROW + 5, frame, false)).toBeNull();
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
