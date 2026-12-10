import type { Node } from 'prosemirror-model';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../../blocks';
import { PageSource } from '../../model/page-source';
import { blockAttrs } from '../../model/schema';
import { groupOf } from '../../ops/blocks';
import { BlockRegistry } from '../../spec/registry';
import { crateHost } from '../../testing/crate-host';
import { HANDLE, LEFT, listLayout, ROW, WIDTH } from '../../testing/list-layout';
import { gutterAt, runsInBox, toRect, type TBlockLayout } from './block-layout';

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
			top: 2 * ROW + ROW / 2 - HANDLE / 2 - frame.top,
			left: LEFT + 24 - frame.left
		});
	});

	it('should keep the gutter of a block in a frame left of the frame, unless it fits inside', async () => {
		// Prepare: a callout's second line, and one nested deep enough that its gutter is clear of the edge
		const doc = await read('> [!tip] Title\n>\n> Second\n>\n> - One\n>   - Two\n>     - Three\n');
		const layout = listLayout(doc);
		const frame = toRect(0, 0, 900, 600);

		// Act
		const at = (row: number): number | undefined =>
			gutterAt(layout, LEFT + 300, row * ROW + 5, frame)?.left;

		// Assert
		expect([at(1), at(2), at(3)]).toEqual([LEFT, LEFT, LEFT]);
		expect(at(4)).toBe(LEFT + 72);
	});

	it('should show no gutter for a pointer far from the text', async () => {
		const doc = await read('One\n');
		const frame = toRect(0, 0, 900, 600);
		expect(gutterAt(listLayout(doc), LEFT - 200, 5, frame)).toBeNull();
		expect(gutterAt(listLayout(doc), LEFT + WIDTH + 100, 5, frame)).toBeNull();
	});
});

describe('runsInBox function', () => {
	it('should select the blocks a rectangle touches, at the level where they are siblings', async () => {
		// Prepare
		const doc = await read('One\n\n- Two\n  - Nested\n\nThree\n');
		const box = { x0: LEFT - 50, y0: 2 * ROW + 5, x1: LEFT + 50, y1: 3 * ROW + 5 };

		// Act
		const runs = runsInBox(listLayout(doc), box);

		// Assert
		const two = blockPos(doc, 'Two');
		const three = blockPos(doc, 'Three');
		expect(runs).toEqual([{ from: two, to: three + (doc.nodeAt(three)?.nodeSize ?? 0) }]);
	});

	it('should select the nested blocks a rectangle touches without their parent’s own row', async () => {
		const doc = await read('One\n\n- Two\n  - Nested\n\nThree\n');
		const box = { x0: LEFT + 300, y0: 2 * ROW + 5, x1: LEFT + 200, y1: 2 * ROW + 20 };
		expect(runsInBox(listLayout(doc), box)).toEqual([blockRun(doc, 'Nested')]);
	});

	it('should select nothing for a rectangle beside the text', async () => {
		const doc = await read('One\n\nTwo\n');
		const box = { x0: LEFT - 90, y0: 5, x1: LEFT - 20, y1: ROW + 5 };
		expect(runsInBox(listLayout(doc), box)).toEqual([]);
	});

	it('should select the touched blocks in each column, dragged either way, as Notion does', async () => {
		// Prepare: two columns side by side, each half the width, under a line above
		const doc = await read(
			'Above\n\n::::columns\n:::column\nL1\n\nL2\n:::\n\n:::column\nR1\n\nR2\n:::\n::::\n'
		);
		const layout = columnsLayout(doc);
		const right = LEFT + (WIDTH * 3) / 4;
		const left = LEFT + WIDTH / 4;

		// Act and assert: from the right margin leftward over R2 only, as from below, it takes R2 alone
		expect(
			runsInBox(layout, { x0: LEFT + WIDTH + 40, y0: 2 * ROW + 5, x1: right, y1: 2 * ROW + 20 })
		).toEqual([blockRun(doc, 'R2')]);
		expect(
			runsInBox(layout, { x0: right, y0: 2 * ROW + 20, x1: LEFT + WIDTH + 40, y1: 2 * ROW + 5 })
		).toEqual([blockRun(doc, 'R2')]);
		// Across both columns, a run in each
		expect(runsInBox(layout, { x0: right, y0: ROW + 5, x1: left, y1: ROW + 20 })).toEqual([
			blockRun(doc, 'L1'),
			blockRun(doc, 'R1')
		]);
		// Over a whole column, its blocks, as Escape selects them, never the column, which draws only its blocks
		const r1 = blockPos(doc, 'R1');
		const r2 = blockRun(doc, 'R2');
		expect(
			runsInBox(layout, {
				x0: LEFT + WIDTH + 40,
				y0: ROW - 0.2,
				x1: LEFT + WIDTH / 2 - 0.2,
				y1: 3 * ROW + 20
			})
		).toEqual([{ from: r1, to: r2.to }]);
		// Reaching the line above, the column list goes whole with it
		const above = blockPos(doc, 'Above');
		const list = doc.nodeAt(above)?.nodeSize ?? 0;
		expect(runsInBox(layout, { x0: right, y0: 5, x1: left, y1: ROW + 5 })).toEqual([
			{ from: above, to: above + list + (doc.nodeAt(above + list)?.nodeSize ?? 0) }
		]);
	});

	it('should take a padded column’s blocks for a rectangle starting in its padding, never the column', async () => {
		// Prepare: columns that start their blocks below a padding, as the editor draws them
		const doc = await read(
			'Above\n\n::::columns\n:::column\nL1\n\nL2\n:::\n\n:::column\nR1\n\nR2\n:::\n::::\n'
		);
		const layout = columnsLayout(doc, PADDING);
		const firstLine = ROW + PADDING;

		// Act: from the right margin, starting in the right column's padding above R1, over R1's line
		const runs = runsInBox(layout, {
			x0: LEFT + WIDTH + 40,
			y0: firstLine - 10,
			x1: LEFT + (WIDTH * 3) / 4,
			y1: firstLine + 10
		});

		// Assert: R1, as Escape on its line selects it
		expect(runs).toEqual([blockRun(doc, 'R1')]);
	});
});

// A column's room above its first block
const PADDING = 12;

/**
 * Blocks laid out as `listLayout` lays them, but a column list's columns side by side, splitting its width, each
 * drawing only its blocks, as the editor draws them
 */
function columnsLayout(doc: Node, padding = 0): TBlockLayout {
	const boxes = new Map<number, ReturnType<typeof toRect>>();
	const stack = (parent: Node, start: number, left: number, width: number, top: number): number => {
		let y = top;
		parent.forEach((node, offset) => {
			if (node.type.name !== 'block') {
				return;
			}
			const pos = start + offset;
			const kind = blockAttrs(node).kind;
			const group = groupOf({ pos, node });
			let bottom = y + (kind === 'columns' || kind === 'column' ? 0 : ROW);
			if (group != null && kind === 'columns') {
				const count = group.node.childCount;
				let tallest = bottom;
				group.node.forEach((column, columnOffset, index) => {
					const at = group.pos + 1 + columnOffset;
					const blocks = groupOf({ pos: at, node: column });
					const x = left + (index * width) / count;
					const end =
						blocks != null
							? stack(blocks.node, blocks.pos + 1, x, width / count, bottom + padding)
							: bottom + padding;
					boxes.set(at, toRect(x, bottom, width / count, end - bottom));
					tallest = Math.max(tallest, end);
				});
				bottom = tallest;
			} else if (group != null) {
				bottom = stack(group.node, group.pos + 1, left, width, bottom);
			}
			boxes.set(pos, toRect(left, y, width, bottom - y));
			y = bottom;
		});
		return y;
	};
	const end = stack(doc, 0, LEFT, WIDTH, 0);
	const list = listLayout(doc);
	return {
		...list,
		content: () => toRect(LEFT, 0, WIDTH, end),
		box: (pos) => boxes.get(pos) ?? null
	};
}

function blockRun(doc: Node, line: string): { from: number; to: number } {
	const pos = blockPos(doc, line);
	return { from: pos, to: pos + (doc.nodeAt(pos)?.nodeSize ?? 0) };
}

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
