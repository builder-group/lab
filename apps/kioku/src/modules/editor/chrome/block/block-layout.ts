import type { Node } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { blockAttrs } from '../../model/schema';
import {
	blockAround,
	blockAt,
	groupOf,
	lineStart,
	parentBlock,
	rangeBlocks,
	selectionRange,
	type TBlock,
	type TBlockRange
} from '../../ops/blocks';
import type { BlockRegistry } from '../../spec/registry';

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
		const handle = this.registry.get(blockAttrs(block.node).kind)?.view?.handle;
		const dom = this.view.nodeDOM(block.pos);
		if (handle != null && dom instanceof HTMLElement) {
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
		const start = lineStart(block);
		if (start != null) {
			try {
				const coords = this.view.coordsAtPos(start);
				if (coords.top >= box.top - 2 && coords.bottom <= box.bottom + 2) {
					return { top: coords.top, height: coords.bottom - coords.top };
				}
			} catch {
				// No text to measure; the box below
			}
		}
		return { top: box.top, height: Math.min(box.height, this.handleHeight()) };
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
}

/** Where the gutter sits for the block at the pointer, relative to `frame`; `null` away from the page's blocks */
export function gutterAt(layout: TBlockLayout, x: number, y: number, frame: TRect): TGutter | null {
	const content = layout.content();
	const isNear =
		y >= content.top && y <= content.bottom && x >= content.left - 96 && x <= content.right + 32;
	const block = isNear ? layout.blockAtPoint(x, y) : null;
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

/** The blocks a selection rectangle touches, at the level where they are siblings; `null` when it touches none */
export function rangeInBox(layout: TBlockLayout, box: TMarquee): TBlockRange | null {
	const content = layout.content();
	const left = Math.min(box.x0, box.x1);
	const right = Math.max(box.x0, box.x1);
	const top = Math.max(Math.min(box.y0, box.y1), content.top + 1);
	const bottom = Math.min(Math.max(box.y0, box.y1), content.bottom - 1);
	const isTouching = right >= content.left && left <= content.right && bottom >= top;
	const first = isTouching ? layout.blockAtPoint(content.left + 2, top) : null;
	const last = isTouching ? layout.blockAtPoint(content.left + 2, bottom) : null;
	if (first == null || last == null) {
		return null;
	}
	return selectionRange(
		layout.doc,
		Math.min(first.pos, last.pos) + 1,
		Math.max(first.pos, last.pos) + 1
	);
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
	/** The block's left edge, which the gutter ends left of */
	left: number;
}

export type TRect = Pick<
	DOMRect,
	'left' | 'top' | 'width' | 'height' | 'right' | 'bottom' | 'x' | 'y'
>;

/** A selection rectangle from where the drag started to the pointer, in viewport coordinates */
export interface TMarquee {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

/*
 * How far left of a block's box the pointer still picks it over a column beside it: past its gutter, the + and the
 * handle and Notion's 10px before the block, at the largest interface size
 */
export const GUTTER_REACH = 64;
// The gutter's buttons' height before the editor is drawn, the probe's at the default interface size
const HANDLE_HEIGHT = 24;
