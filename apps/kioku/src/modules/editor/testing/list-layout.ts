import type { Node } from 'prosemirror-model';
import { toRect, type TBlockLayout, type TRect } from '../chrome/block/block-layout';
import { blockAttrs } from '../model/schema';
import type { TBlock } from '../ops/blocks';

/**
 * A page's blocks laid out as a plain list, for the block chrome's geometry without a window: each block's own line is
 * `ROW` high, one below the other in the page's order, and a block's box also holds its nested blocks, each level
 * `INDENT` further right, a callout framing its own. The content starts at `LEFT` and is `WIDTH` wide.
 */
export function listLayout(doc: Node): TBlockLayout {
	const rows: { block: TBlock; box: TRect }[] = [];
	const boxes = new Map<number, TRect>();
	let row = 0;
	const visit = (parent: Node, offset: number, depth: number): void => {
		parent.forEach((child, childOffset) => {
			const pos = offset + childOffset;
			if (child.type.name !== 'block') {
				visit(child, pos + 1, depth);
				return;
			}
			const top = row * ROW;
			const entry = { block: { pos, node: child }, box: toRect(0, 0, 0, 0) };
			rows.push(entry);
			row++;
			visit(child, pos + 1, depth + 1);
			const left = LEFT + depth * INDENT;
			entry.box = toRect(left, top, LEFT + WIDTH - left, row * ROW - top);
			boxes.set(pos, entry.box);
		});
	};
	visit(doc, 0, 0);
	const content = toRect(LEFT, 0, WIDTH, row * ROW);
	return {
		doc,
		content: () => content,
		box: (pos) => boxes.get(pos) ?? null,
		isShown: () => true,
		blockAtPoint: (_x, y) =>
			rows.find(({ box }) => y >= box.top && y < box.top + ROW)?.block ?? null,
		firstLine: (_block, box) => ({ top: box.top, height: ROW }),
		isFrame: ({ node }) => blockAttrs(node).kind === 'callout',
		textLeft: (_block, box) => box.left,
		handleHeight: () => HANDLE,
		emptyHintAt: () => null
	};
}

export const ROW = 30;
// The gutter's buttons' height
export const HANDLE = 24;
const INDENT = 24;
export const LEFT = 100;
export const WIDTH = 700;
