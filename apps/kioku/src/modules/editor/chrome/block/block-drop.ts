import { blockAttrs } from '../../model/schema';
import {
	groupOf,
	parentBlock,
	type TBlock,
	type TBlockRange,
	type TDropTarget
} from '../../ops/blocks';
import { canDropBeside, type TBesideTarget } from '../../ops/columns';
import type { BlockRegistry } from '../../spec/registry';
import { holdsBlocks } from '../../spec/types';
import { columnRight, type TBlockLayout, type TRect } from './block-layout';

/**
 * Where blocks dropped at the pointer land: before the block under it in its upper half, else after it, as the
 * first of its nested blocks when they show, into it as its last block when the pointer is right of a block that
 * holds blocks, into an open empty block on its hint, and out to a parent's level when the pointer is left of a
 * last nested block. Never into or beside the dragged `range` itself. The line is relative to `frame`.
 */
export function dropAt(
	layout: TBlockLayout,
	registry: BlockRegistry,
	range: TBlockRange,
	x: number,
	y: number,
	frame: TRect
): TDrop<TDropTarget> | null {
	const content = layout.content();
	// A drop inside a column draws its line across that column only, not the whole row of columns
	const lineAt = (top: number, left: number, pos: number): TLine => ({
		top: top - frame.top - 2,
		left: left - frame.left,
		width: Math.max(24, (columnRight(layout, registry, pos) ?? content.right) - left)
	});
	const isDragged = (pos: number): boolean => pos >= range.from && pos < range.to;
	const hint = layout.emptyHintAt(x, y);
	if (hint != null && !isDragged(hint.pos)) {
		return {
			target: { into: hint.pos, isFirst: true },
			line: lineAt(hint.box.top, hint.box.left, hint.pos)
		};
	}
	const block = layout.blockAtPoint(x, y);
	const rect = block != null ? layout.box(block.pos) : null;
	if (block == null || rect == null || isDragged(block.pos)) {
		return null;
	}
	const group = groupOf(block);
	const line = layout.firstLine(block, rect);
	if (y < line.top + line.height / 2) {
		return { target: { before: block.pos }, line: lineAt(rect.top, rect.left, block.pos) };
	}
	if (group != null && layout.isShown(group.pos)) {
		const first = layout.box(group.pos + 1) ?? rect;
		return {
			target: { before: group.pos + 1 },
			line: lineAt(first.top, first.left, block.pos)
		};
	}
	const textLeft = layout.textLeft(block, rect);
	if (holdsBlocks(registry.get(blockAttrs(block.node).kind)) && x > textLeft + 40) {
		return {
			target: { into: block.pos, isFirst: false },
			line: lineAt(rect.bottom, textLeft + 24, block.pos)
		};
	}
	// Left of a last nested block: after its parent, as far out as the pointer is
	let after: TBlock = block;
	let afterRect = rect;
	for (;;) {
		const $after = layout.doc.resolve(after.pos);
		const isLast = $after.index() === $after.parent.childCount - 1;
		const parent = parentBlock(layout.doc, after.pos);
		const parentRect = parent != null ? layout.box(parent.pos) : null;
		if (!isLast || parent == null || parentRect == null || x >= afterRect.left - 8) {
			break;
		}
		after = parent;
		afterRect = parentRect;
	}
	const end = after.pos + after.node.nodeSize;
	if (end > range.from && end <= range.to) {
		return null;
	}
	return { target: { after: end }, line: lineAt(rect.bottom, afterRect.left, after.pos) };
}

/**
 * Blocks dropped on another block's left or right edge go into a column beside it, as in Notion, which a vertical
 * line shows: on its last 48px or a little past it, or up to 40px left of its text once the pointer has come there
 * from elsewhere (`isFromAside`), since a drag straight down from the handle passes there. Only top-level blocks and
 * blocks in columns take columns, as only those the file can hold beside each other.
 */
export function besideAt(
	layout: TBlockLayout,
	registry: BlockRegistry,
	range: TBlockRange,
	x: number,
	y: number,
	frame: TRect,
	isFromAside: boolean
): TDrop<TBesideTarget> | null {
	const block = layout.blockAtPoint(x, y);
	const rect = block != null ? layout.box(block.pos) : null;
	if (block == null || rect == null) {
		return null;
	}
	const isInside = block.pos >= range.from && block.pos < range.to;
	if (isInside || !canDropBeside(layout.doc, block.pos, registry)) {
		return null;
	}
	const side =
		isFromAside && x >= rect.left - 40 && x < rect.left + 4
			? 'left'
			: x > rect.right - 48 && x < rect.right + 24
				? 'right'
				: null;
	if (side == null || y < rect.top || y > rect.bottom) {
		return null;
	}
	const edge = side === 'left' ? rect.left - 6 : rect.right + 4;
	return {
		target: { beside: block.pos, side },
		line: { top: rect.top - frame.top, left: edge - frame.left, width: 3, height: rect.height }
	};
}

/** No blocks, as files from outside are, so every place in the page takes a drop */
export const NO_RANGE: TBlockRange = { from: -1, to: -1 };

/** Where a drop lands, and the line that shows it */
export interface TDrop<TTarget> {
	target: TTarget;
	line: TLine;
}

/** A drop line, relative to the editor's frame */
export interface TLine {
	top: number;
	left: number;
	width: number;
	/** A vertical line's height, for a drop beside a block */
	height?: number;
}
