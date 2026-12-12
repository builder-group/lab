import type { Node } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import type { TMarquee } from '@/components';
import { blockAttrs } from '../../model/schema';
import {
	blockAround,
	blockAt,
	blockRange,
	groupOf,
	lineStart,
	parentBlock,
	rangeBlocks,
	type TBlock,
	type TBlockRange
} from '../../ops/blocks';
import type { BlockRegistry } from '../../spec/registry';
import type { TBlockView } from '../../spec/types';

/**
 * How a page's blocks lie on screen, in viewport coordinates. `ViewLayout` measures the editor; the chrome's rules of
 * where the gutter sits, where a drop lands and what a selection rectangle takes read only this, so a test can give
 * them boxes of its own.
 */
export interface TBlockLayout {
	readonly doc: Node;
	/** The editor's content box */
	content: () => TRect;
	/** The box of the element at `pos`, `null` where there is none */
	box: (pos: number) => TRect | null;
	/** Whether the element at `pos` shows, as a closed toggle's nested blocks don't */
	isShown: (pos: number) => boolean;
	/** The innermost block whose own row is at the pointer's height, wherever the pointer is across the page */
	blockAtPoint: (x: number, y: number) => TBlock | null;
	/**
	 * The box the gutter centers on and the drop line measures against: a block's first line, or for a block drawn as
	 * a box, the handle's height at the box's top or the element it centers on, see `TBlockView.handle`
	 */
	firstLine: (block: TBlock, box: TRect) => { top: number; height: number };
	/** The block's first line of text, `null` without one on screen */
	textLine: (block: TBlock, box: TRect) => { top: number; height: number } | null;
	/**
	 * The block in `block` whose first line its handle stands on, as a synced block's, see `TBlockView.handle`; `null`
	 * when that block is drawn as a preview, such as a database view, which keeps its own handle
	 */
	handleBlock: (block: TBlock) => TBlock | null;
	/** Where the block's text starts */
	textLeft: (block: TBlock, box: TRect) => number;
	/** The height of the gutter's buttons as drawn, which the interface size sets */
	handleHeight: () => number;
	/** The empty hint at the point, such as an open empty toggle's, with the block that shows it */
	emptyHintAt: (x: number, y: number) => { pos: number; box: TRect } | null;
}

/** The editor's blocks as they lie on screen now */
export class ViewLayout implements TBlockLayout {
	constructor(
		private readonly view: EditorView,
		private readonly registry: BlockRegistry
	) {}

	get doc(): Node {
		return this.view.state.doc;
	}

	content(): TRect {
		return this.view.dom.getBoundingClientRect();
	}

	box(pos: number): TRect | null {
		const dom = this.view.nodeDOM(pos);
		return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
	}

	isShown(pos: number): boolean {
		const dom = this.view.nodeDOM(pos);
		return dom instanceof HTMLElement && dom.getClientRects().length > 0;
	}

	blockAtPoint(x: number, y: number): TBlock | null {
		const content = this.content();
		const left = Math.min(Math.max(x, content.left + 2), content.right - 2);
		const found = this.view.posAtCoords({ left, top: y });
		if (found == null) {
			return null;
		}
		let block = blockAround(this.doc, found.inside >= 0 ? found.inside : found.pos);
		// A position between a block's line and its nested blocks belongs to the nested block under the pointer
		while (block != null) {
			const group = groupOf(block);
			if (group == null) {
				break;
			}
			let inner: TBlock | null = null;
			group.node.forEach((child, offset) => {
				const pos = group.pos + 1 + offset;
				const rect = this.box(pos);
				if (rect != null) {
					// Columns stand side by side: the last one whose gutter or text the pointer is right of wins
					const isUnder = y >= rect.top && y < rect.bottom;
					const isRightOf = x >= rect.left - GUTTER_REACH;
					if ((inner == null && isUnder) || (isUnder && isRightOf)) {
						inner = { pos, node: child };
					}
				}
			});
			if (inner == null) {
				break;
			}
			block = inner;
		}
		return block;
	}

	firstLine(block: TBlock, box: TRect): { top: number; height: number } {
		const first = this.handleBlock(block);
		if (first != null) {
			return this.firstLine(first, this.box(first.pos) ?? box);
		}
		const handle = this.handle(block);
		const dom = this.view.nodeDOM(block.pos);
		if (handle != null && handle !== 'first-block' && dom instanceof HTMLElement) {
			const selector = 'top' in handle ? handle.top : handle.center;
			const part = (
				selector === ':scope' ? dom : dom.querySelector(selector)
			)?.getBoundingClientRect();
			if (part != null && part.height > 0) {
				return 'top' in handle
					? { top: part.top, height: this.handleHeight() }
					: { top: part.top, height: part.height };
			}
		}
		return (
			this.textLine(block, box) ?? {
				top: box.top,
				height: Math.min(box.height, this.handleHeight())
			}
		);
	}

	textLine(block: TBlock, box: TRect): { top: number; height: number } | null {
		const start = lineStart(block);
		if (start == null) {
			return null;
		}
		try {
			const { top, bottom } = this.view.coordsAtPos(start);
			return top >= box.top - 2 && bottom <= box.bottom + 2 ? { top, height: bottom - top } : null;
		} catch {
			// No text to measure
			return null;
		}
	}

	handleBlock(block: TBlock): TBlock | null {
		const group = this.handle(block) === 'first-block' ? groupOf(block) : null;
		const first = group?.node.firstChild;
		if (group == null || first == null) {
			return null;
		}
		// A block drawn as a preview, such as a database view, has no line of text to share and keeps its handle
		const isPreview = this.registry.get(blockAttrs(first).kind)?.view?.preview != null;
		return isPreview ? null : { pos: group.pos + 1, node: first };
	}

	handleHeight(): number {
		// The gutter's probe, drawn at its buttons' height in the editor's frame, see `BlockGutter`
		const probe = this.view.dom
			.closest('.kioku-kernel')
			?.parentElement?.querySelector<HTMLElement>(':scope > [data-gutter-probe]');
		return probe?.offsetHeight || HANDLE_HEIGHT;
	}

	textLeft(block: TBlock, box: TRect): number {
		const start = lineStart(block);
		if (start == null) {
			return box.left;
		}
		try {
			return this.view.coordsAtPos(start).left;
		} catch {
			return box.left;
		}
	}

	emptyHintAt(x: number, y: number): { pos: number; box: TRect } | null {
		const hint = document.elementFromPoint(x, y)?.closest('.kk-empty-hint');
		if (!(hint instanceof HTMLElement) || !this.view.dom.contains(hint)) {
			return null;
		}
		const holder = blockAround(this.doc, this.view.posAtDOM(hint, 0));
		return holder != null ? { pos: holder.pos, box: hint.getBoundingClientRect() } : null;
	}

	private handle(block: TBlock): TBlockView['handle'] {
		return this.registry.get(blockAttrs(block.node).kind)?.view?.handle;
	}
}

/** Where the gutter sits for the block at the pointer, relative to `frame`; `null` away from the page's blocks */
export function gutterAt(layout: TBlockLayout, x: number, y: number, frame: TRect): TGutter | null {
	const content = layout.content();
	const isNear =
		y >= content.top && y <= content.bottom && x >= content.left - 96 && x <= content.right + 32;
	const inner = isNear ? layout.blockAtPoint(x, y) : null;
	const block = inner != null ? gutterBlock(layout, inner, y) : null;
	const box = block != null ? layout.box(block.pos) : null;
	if (block == null || box == null) {
		return null;
	}
	const line = layout.firstLine(block, box);
	return {
		pos: block.pos,
		top: Math.round(line.top + line.height / 2 - layout.handleHeight() / 2 - frame.top),
		left: Math.round(box.left - frame.left)
	};
}

/** The block the gutter shows for with the pointer on `block`: it, or the one it is in whose handle stands on its line */
function gutterBlock(layout: TBlockLayout, block: TBlock, y: number): TBlock {
	const holder = parentBlock(layout.doc, block.pos);
	const box = layout.box(block.pos);
	if (holder == null || box == null || layout.handleBlock(holder)?.pos !== block.pos) {
		return block;
	}
	// Over its text too where the handle stands above that, as a callout's
	const line = layout.textLine(block, box) ?? layout.firstLine(block, box);
	return y < line.top + line.height ? holder : block;
}

/** The box around a run of blocks, `null` when none of them is drawn */
export function boxAround(layout: TBlockLayout, range: TBlockRange): TRect | null {
	const boxes = rangeBlocks(layout.doc, range).flatMap(({ pos }) => layout.box(pos) ?? []);
	if (!boxes.length) {
		return null;
	}
	const left = Math.min(...boxes.map((b) => b.left));
	const top = Math.min(...boxes.map((b) => b.top));
	const right = Math.max(...boxes.map((b) => b.right));
	const bottom = Math.max(...boxes.map((b) => b.bottom));
	return toRect(left, top, right - left, bottom - top);
}

/**
 * The blocks a selection rectangle touches, as Notion selects them: by each block's drawn box, whatever the drag's
 * direction, as runs of siblings top to bottom; none when it touches no block. Of several siblings it touches, the run
 * from the first to the last; of one, the block when the rectangle covers it whole or touches its own row, else the
 * blocks it touches among its nested ones, so a rectangle over a list item's nested items selects those. Siblings side
 * by side, as columns are, each take the blocks touched inside them, a run per column, so a column list is selected as
 * one block only when the rectangle covers it whole or reaches a block beside it.
 */
export function runsInBox(layout: TBlockLayout, box: TMarquee): TBlockRange[] {
	const marquee = toRect(
		Math.min(box.x0, box.x1),
		Math.min(box.y0, box.y1),
		Math.abs(box.x1 - box.x0),
		Math.abs(box.y1 - box.y0)
	);
	return touchedAmong(layout, childBlocks(layout.doc, 0), marquee);
}

/** The runs a rectangle selects among `siblings`, see `runsInBox` */
function touchedAmong(layout: TBlockLayout, siblings: TBlock[], marquee: TRect): TBlockRange[] {
	const touched = siblings.flatMap((block) => {
		const box = layout.isShown(block.pos) ? layout.box(block.pos) : null;
		return box != null && overlaps(box, marquee, 'x') && overlaps(box, marquee, 'y')
			? [{ block, box }]
			: [];
	});
	const first = touched[0];
	const last = touched.at(-1);
	if (first == null || last == null) {
		return [];
	}
	// Siblings side by side, as columns are, whether the rectangle touches one of them or several
	const shown = siblings.flatMap((block) =>
		layout.isShown(block.pos) ? (layout.box(block.pos) ?? []) : []
	);
	const isRow = isSideBySide(shown);
	if (isSideBySide(touched.map(({ box }) => box))) {
		return touched.flatMap(({ block, box }) => touchedIn(layout, block, box, marquee, isRow));
	}
	if (first !== last) {
		return [{ from: first.block.pos, to: last.block.pos + last.block.node.nodeSize }];
	}
	return touchedIn(layout, first.block, first.box, marquee, isRow);
}

/** Whether two of the boxes sit side by side, sharing most of their height; stacked ones share at most a margin's */
function isSideBySide(boxes: TRect[]): boolean {
	return boxes.some((box, i) =>
		boxes
			.slice(i + 1)
			.some(
				(other) =>
					Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) >
					Math.min(box.height, other.height) / 2
			)
	);
}

/**
 * The runs a rectangle touching `block` selects in it: the block itself, or the touched ones among its nested blocks. A
 * column, a block in a row of siblings, draws only its nested blocks, so a rectangle covering it or reaching its blocks
 * from its padding above them selects those blocks, as Escape does, never the column, so a selection draws one plate
 * from the blocks' own boxes, without the column's padding.
 */
function touchedIn(
	layout: TBlockLayout,
	block: TBlock,
	box: TRect,
	marquee: TRect,
	isInRow: boolean
): TBlockRange[] {
	const nested = groupOf(block);
	const children = nested != null ? childBlocks(nested.node, nested.pos + 1) : [];
	const firstChild = children[0] != null ? layout.box(children[0].pos) : null;
	const isCovered =
		marquee.left <= box.left &&
		marquee.right >= box.right &&
		marquee.top <= box.top &&
		marquee.bottom >= box.bottom;
	// Its own row is what it draws above its nested blocks; a column has none, its padding being no block's
	const ownBottom = firstChild != null ? firstChild.top : box.bottom;
	const hasOwnRow = !isInRow && ownBottom - box.top > 2;
	if ((isCovered && !isInRow) || firstChild == null || (hasOwnRow && marquee.top < ownBottom)) {
		return [blockRange(block)];
	}
	const inner = touchedAmong(layout, children, marquee);
	return inner.length > 0 ? inner : [blockRange(block)];
}

/** The blocks directly in `parent`, whose content starts at `start` */
function childBlocks(parent: Node, start: number): TBlock[] {
	const out: TBlock[] = [];
	parent.forEach((node, offset) => {
		if (node.type.name === 'block') {
			out.push({ pos: start + offset, node });
		}
	});
	return out;
}

/** Whether a rectangle reaches into a box along `axis`, more than a hairline */
function overlaps(a: TRect, b: TRect, axis: 'x' | 'y'): boolean {
	return axis === 'x'
		? Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
		: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
}

/** The right edge of the column holding the block at `pos`, `null` for a block outside columns */
export function columnRight(
	layout: TBlockLayout,
	registry: BlockRegistry,
	pos: number
): number | null {
	for (let at = blockAt(layout.doc, pos); at != null; at = parentBlock(layout.doc, at.pos)) {
		const isColumn = registry.get(blockAttrs(at.node).kind)?.traits?.layout === 'column';
		const box = isColumn ? layout.box(at.pos) : null;
		if (box != null) {
			return box.right;
		}
	}
	return null;
}

/** A box from its top left corner and size */
export function toRect(left: number, top: number, width: number, height: number): TRect {
	return {
		left,
		top,
		width,
		height,
		right: left + width,
		bottom: top + height,
		x: left,
		y: top
	};
}

/** Where the gutter sits, relative to the frame, for the block at `pos` */
export interface TGutter {
	pos: number;
	/** The top of its buttons */
	top: number;
	/** The left edge of its block, which the gutter ends left of */
	left: number;
}

export type TRect = Pick<
	DOMRect,
	'left' | 'top' | 'width' | 'height' | 'right' | 'bottom' | 'x' | 'y'
>;

/*
 * How far left of a block's box its gutter reaches, the + and the handle and Notion's 10px before the block, at the
 * largest interface size, so the pointer there still picks it over a column beside it
 */
const GUTTER_REACH = 64;
// The gutter's buttons' height before the editor is drawn, the probe's at the default interface size
const HANDLE_HEIGHT = 24;
